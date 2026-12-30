import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { serve } from '../../test-support/browser.mjs';
import { PRINTED_SECRETS } from '../../test-support/fake-secret.mjs';
import { USAGE, measureCommand, measureRequest } from './measure-runs.mjs';
import { median } from './series.mjs';

const MEGABYTE = 1_000_000;

let root;
let server;
let origin;

before(async () => {
	root = mkdtempSync(join(tmpdir(), 'runs-'));
	writeFileSync(join(root, 'hold.js'), 'Buffer.alloc(Number(process.env.HOLD), 1); console.log(process.env.HOLD);');
	server = await serve((request, response) => {
		if (request.url === '/missing') {
			response.writeHead(404).end();
		} else {
			setTimeout(() => response.end('ok'), 30);
		}
	});
	origin = server.url;
});

after(async () => {
	await server?.stop();
	rmSync(root, { recursive: true, force: true });
});

describe('USAGE', () => {
	it('reads what each system reports, also with a comma in a number', () => {
		const used = { memory: 2_048_000, processor: 1500 };

		for (const mark of ['.', ',']) {
			assert.deepEqual(USAGE.linux.read(`2000 1${mark}25 0${mark}25\n`), used);
			assert.deepEqual(
				USAGE.darwin.read(
					`        2${mark}00 real         1${mark}25 user         0${mark}25 sys\n             2048000  maximum resident set size\n`,
				),
				used,
			);
		}
	});
});

describe('measureCommand', () => {
	const side = (hold) => ({ cwd: root, env: { ...process.env, HOLD: String(hold) } });

	const timing = { name: 'Hold', command: 'node hold.js' };
	const sides = { base: side(1), head: side(200 * MEGABYTE) };
	const withoutTime = !existsSync('/usr/bin/time') && 'this computer has no /usr/bin/time, which reports memory';

	it('measures the time, and keeps what the command printed', async () => {
		const {
			series: [time],
			output,
		} = await measureCommand(timing, sides, () => false);

		assert.deepEqual(output, { base: '1\n', head: `${200 * MEGABYTE}\n` });
		assert.deepEqual([time.group, time.name], ['Hold', 'Time']);
		assert.equal(time.base.length, 5);
		assert.equal(time.head.length, 5);
	});

	it('measures the peak memory', { skip: withoutTime }, async () => {
		const { series } = await measureCommand(timing, sides, () => false);
		const memory = series.find(({ name }) => name === 'Peak memory');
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
				[3.5, 3.5, 3.5, 3.5, 3.5],
				[2.5, 2.5, 2.5, 2.5, 2.5],
			],
		);
		assert.deepEqual([series[0].around, series[1].name, series[1].around], [undefined, 'Time', true]);
	});

	it(
		'measures how busy a command keeps processors, and leaves it out of one that is too short to tell',
		{ skip: withoutTime },
		async () => {
			const work = 'while (process.env.HOLD > 0 && process.cpuUsage().user < process.env.HOLD * 1000);';
			const processorOf = async (hold) => {
				const { series } = await measureCommand(
					{ name: 'Work', command: `node -e "${work}"` },
					{ base: side(hold), head: side(hold) },
					() => false,
				);

				return series.find(({ name }) => name === 'Processor time');
			};

			assert.ok(Math.min(...(await processorOf(300)).base) >= 250);
			assert.equal(await processorOf(0), undefined);
		},
	);

	it('reads the processor time where a system writes a comma in a number', { skip: withoutTime }, async () => {
		const env = { ...process.env, LC_ALL: 'de_DE.UTF-8' };
		const work = 'while (process.cpuUsage().user < 300_000);';
		const { series } = await measureCommand(
			{ name: 'Work', command: `node -e "${work}"` },
			{ base: { cwd: root, env }, head: { cwd: root, env } },
			() => false,
		);

		assert.ok(series.some(({ name }) => name === 'Processor time'));
	});

	it('measures the files a command writes, and what it prints when that differs', async () => {
		const write = "require('fs').writeFileSync('out.json', '1'.repeat(process.env.HOLD))";
		const print = "console.log('x'.repeat(process.env.HOLD) + '\\nmeasure Rows: ' + process.env.HOLD + ' count')";
		const { series } = await measureCommand(
			{ name: 'Export', command: `node -e "${write}; ${print}"`, outputFiles: ['out.json'] },
			{ base: side(20), head: side(5) },
			() => false,
		);
		const named = Object.fromEntries(series.map((item) => [item.name, item]));

		assert.deepEqual(named['Size of `out.json`'].base, [20, 20, 20, 20, 20]);
		assert.equal(named['Size of `out.json`'].better, 'neither');
		assert.equal(named['Size of `out.json`'].around, undefined);
		assert.equal(named['Printed text'].base[0] - named['Printed text'].head[0], 15);
	});

	it('refuses a file that the command did not write', async () => {
		await assert.rejects(
			measureCommand(
				{ name: 'x', command: 'node -e 0', outputFiles: ['no.json'] },
				{ base: side(1), head: side(1) },
				() => false,
			),
			/did not write `no\.json` on the base commit/,
		);
	});

	it('refuses a file that was there before and that the command left alone', async () => {
		writeFileSync(join(root, 'old.json'), '{}');

		await assert.rejects(
			measureCommand(
				{ name: 'x', command: 'node -e 0', outputFiles: ['old.json'] },
				{ base: side(1), head: side(1) },
				() => false,
			),
			/did not write `old\.json` on the base commit/,
		);
	});

	it('leaves out what a command prints when it is the same on both commits', async () => {
		const { series } = await measureCommand(
			{ name: 'x', command: 'node -p 1' },
			{ base: side(1), head: side(1) },
			() => false,
		);

		assert.ok(series.every(({ name }) => name !== 'Printed text'));
	});

	it('refuses a printed time that is longer than the command ran', async () => {
		const print = "console.log('measure One call: ' + process.env.HOLD + ' ms')";

		await assert.rejects(
			measureCommand(
				{ name: 'x', command: `node -e "${print}"` },
				{ base: side(9_000_000), head: side(1) },
				() => false,
			),
			/printed 9000000 ms for `measure One call`, but ran for only \d+ ms, .* on the base commit/,
		);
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
			({ message }) => message.endsWith('exited with code 4 on the base commit'),
		);

		const failing = `node -e "for (let i = 0; i < 20; i += 1) console.error('line ' + i); process.exit(4)"`;

		await assert.rejects(
			measureCommand({ name: 'x', command: failing }, sides, () => true),
			/exited with code 4 on the base commit:\nline 12\n[\s\S]*line 19$/,
		);
	});

	it('hides the private values and the folder in what a failed command printed', async () => {
		const [[line]] = PRINTED_SECRETS;
		const [name, secret] = line.split('=');
		const { cwd, env } = side(1);
		const sides = { base: { cwd, env: { ...env, [name]: secret } }, head: side(1) };
		const command = `node -e "console.error(process.env.${name} + ' in ' + process.cwd()); process.exit(4)"`;

		await assert.rejects(
			measureCommand({ name: 'x', command }, sides, () => true),
			({ message }) => message.endsWith('on the base commit:\n[REDACTED] in .'),
		);
	});
});

describe('measureRequest', () => {
	it('measures how long the server takes to answer, and how much it sends', async () => {
		const timing = { name: 'Slow', request: '/slow' };
		const [time, size] = await measureRequest(timing, { base: origin, head: origin }, () => false);

		assert.equal(time.base.length, 5);
		assert.ok(Math.min(...time.base, ...time.head) >= 25);
		assert.deepEqual([size.name, size.base], ['Response size', [2, 2, 2, 2, 2]]);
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
