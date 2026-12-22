import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { openBrowser } from '../browser/browser.mjs';
import { CliError } from '../core/cli-error.mjs';
import { measureCommand, measurePage, measureRequest, median, onCommit } from './measure-runs.mjs';

const MEGABYTE = 1_000_000;

let root;
let server;
let origin;

/** Returns a page whose button makes scripts keep `count` more objects. */
const page = (count) => `<!doctype html><h1>Hello</h1>
	<button onclick="window.kept = Array.from({ length: ${count} }, (_, i) => ({ i }))">Fill</button>`;

before(async () => {
	root = mkdtempSync(join(tmpdir(), 'runs-'));
	writeFileSync(join(root, 'hold.js'), 'Buffer.alloc(Number(process.env.HOLD), 1); console.log(process.env.HOLD);');
	server = createServer((request, response) => {
		if (request.url === '/missing') {
			response.writeHead(404).end();
		} else if (request.url === '/slow') {
			setTimeout(() => response.end('ok'), 30);
		} else {
			response.setHeader('content-type', 'text/html');
			response.end(page(request.url === '/head/' ? 300_000 : 1));
		}
	});
	await new Promise((done) => server.listen(0, '127.0.0.1', done));
	origin = `http://localhost:${server.address().port}`;
});

after(async () => {
	await new Promise((done) => server.close(done));
	rmSync(root, { recursive: true, force: true });
});

describe('median', () => {
	it('takes the middle, or the mean of the two in the middle', () => {
		assert.equal(median([30, 10, 20]), 20);
		assert.equal(median([40, 10, 20, 30]), 25);
	});
});

describe('onCommit', () => {
	it('names the commit in a problem, and leaves a defect as it is', async () => {
		const defect = new TypeError('x');

		await assert.rejects(
			onCommit('head', () => Promise.reject(new CliError('it broke'))),
			/^CliError: it broke on the head commit$/,
		);
		await assert.rejects(
			onCommit('head', () => Promise.reject(defect)),
			(error) => error === defect,
		);
	});
});

describe('measureCommand', () => {
	const side = (hold) => ({ cwd: root, env: { ...process.env, HOLD: String(hold) } });

	it('measures the time and, on macOS and Linux, the peak memory', async (test) => {
		const timing = { name: 'Hold', command: 'node hold.js' };
		const sides = { base: side(1), head: side(200 * MEGABYTE) };
		const { series, output } = await measureCommand(timing, sides, () => false);
		const [time, memory] = series;

		assert.deepEqual(output, { base: '1\n', head: `${200 * MEGABYTE}\n` });
		assert.deepEqual([time.group, time.name], ['Hold', 'Time']);
		assert.equal(time.base.length, 3);
		assert.equal(time.head.length, 3);

		if (!memory) {
			test.diagnostic('this computer does not report peak memory');

			return;
		}

		const growth = median(memory.head) - median(memory.base);

		assert.equal(memory.unit, 'bytes');
		assert.ok(growth > 150 * MEGABYTE && growth < 250 * MEGABYTE, `grew by ${growth} bytes`);
	});

	it('puts the figures that a command prints first, from every counted run', async () => {
		const print = "console.log('measure one call: ' + process.env.HOLD + '.5 ms')";
		const { series } = await measureCommand(
			{ name: 'Parse', command: `node -e "${print}"` },
			{ base: side(3), head: side(2) },
			() => false,
		);

		assert.deepEqual([series[0].group, series[0].name], ['Parse', 'One call']);
		assert.deepEqual(
			[series[0].base, series[0].head],
			[
				[3.5, 3.5, 3.5],
				[2.5, 2.5, 2.5],
			],
		);
		assert.deepEqual([series[0].around, series[1].name, series[1].around], [undefined, 'Time', true]);
	});

	it('refuses a figure that only one commit prints', async () => {
		const print = "process.env.HOLD === '1' && console.log('measure One call: 3 ms')";

		await assert.rejects(
			measureCommand({ name: 'x', command: `node -e "${print}"` }, { base: side(1), head: side(2) }, () => false),
			/did not print `measure One call` in ms on every run/,
		);
	});

	it('says why a command could not be measured', async () => {
		const sides = { base: side(1), head: side(1) };

		await assert.rejects(
			measureCommand({ name: 'x', command: 'node -e "process.exit(4)"' }, sides, () => true),
			/exited with code 4 on the base commit/,
		);
	});
});

describe('measureRequest', () => {
	it('measures how long the server takes to answer', async () => {
		const timing = { name: 'Slow', request: '/slow' };
		const [time, ...others] = await measureRequest(timing, { base: origin, head: origin }, () => false);

		assert.equal(time.base.length, 3);
		assert.ok(Math.min(...time.base, ...time.head) >= 25);
		assert.equal(others.length, 0);
	});

	it('says why a request could not be measured', async () => {
		const closed = { base: origin, head: 'http://localhost:1' };

		await assert.rejects(
			measureRequest({ name: 'x', request: '/missing' }, closed, () => true),
			/`GET \/missing` answered with status 404 on the base commit/,
		);
		await assert.rejects(
			measureRequest({ name: 'x', request: '/slow' }, closed, () => true),
			/`GET \/slow` got no answer: .* on the head commit/,
		);
	});
});

describe('measurePage', () => {
	let browser;

	before(async () => {
		browser = await openBrowser();
		assert.ok(browser, 'run `create-pr-artifacts.mjs setup --yes` before these tests');
	});

	after(() => browser.close());

	it('measures paint, work, and the memory that is left after the steps', async () => {
		const origins = { base: `${origin}/base`, head: `${origin}/head` };
		const steps = [{ action: 'click', selector: 'button' }];
		const series = await measurePage(browser, origins, { path: '/', steps });
		const memory = series.at(-1);

		assert.deepEqual(
			series.map(({ name }) => name),
			[
				'Largest contentful paint',
				'Main-thread work, loading',
				'Main-thread work, using the page',
				'JavaScript memory',
			],
		);
		assert.ok(series.every(({ group }) => group === 'The page `/`'));
		assert.ok(series.every(({ base, head }) => base.length === 5 && head.length === 5));
		assert.ok(Math.min(...memory.head) > Math.max(...memory.base) + 3 * MEGABYTE);
	});

	it('says which step failed', async () => {
		const steps = [{ action: 'press', value: 'NoSuchKey' }];

		await assert.rejects(
			measurePage(browser, { base: origin, head: origin }, { path: '/', steps }),
			/`press "NoSuchKey"` failed: .* on the base commit/,
		);
	});
});
