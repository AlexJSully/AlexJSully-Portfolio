import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startExample } from '../../test-support/example-site.mjs';
import { runCase, toRecord } from './run-case.mjs';

const RATES = {
	name: 'Rates',
	kind: 'third-party',
	env: { RATES_URL: '{url}' },
	hosts: ['rates.example.com'],
	answers: [
		{ call: 'GET /rates', status: 503, times: 1 },
		{ call: 'GET /rates', body: { cad: 1.4 } },
	],
};

/** A program that asks a service, some times until it answers, and leaves a file behind. */
const program = (tries) => `const { existsSync, writeFileSync } = require('node:fs');
(async () => {
	if (existsSync('left.txt')) throw new Error('left over');
	writeFileSync('left.txt', 'x');
	for (let turn = 1; turn <= ${tries}; turn += 1) {
		const answer = await fetch(process.env.RATES_URL + '/rates');
		if (answer.ok) return console.log('rate', (await answer.json()).cad, 'from', process.env.RATES_URL, 'in', process.cwd());
	}
	console.error('no rate');
	process.exitCode = 3;
})();`;

/** A server that answers with what a service says, and remembers it. */
const server = (isKept) => `let kept;
require('node:http').createServer(async (request, response) => {
	if (request.url === '/') return response.end('<title>x</title>');
	kept = (${isKept} && kept) || (await (await fetch(process.env.RATES_URL + '/rates')).text());
	response.end(kept);
}).listen(process.env.PORT);`;

/** A server whose page shows what a service says, and keeps that in its memory or in a file. */
const pageServer = (keeps) => `const { existsSync, readFileSync, writeFileSync } = require('node:fs');
let kept = existsSync('kept.txt') ? readFileSync('kept.txt', 'utf8') : undefined;
require('node:http').createServer(async (request, response) => {
	if (request.url !== '/page') return response.end('<title>x</title>');
	kept ??= await (await fetch(process.env.RATES_URL + '/rates')).text();
	if (${keeps === 'file'}) writeFileSync('kept.txt', kept);
	response.setHeader('content-type', 'text/html');
	response.end('<title>x</title><p>' + kept + '</p>' + (process.argv[2] === 'hooks' ? '<script>globalThis.look = (text) => document.body.append(text);</script>' : ''));
}).listen(process.env.PORT);`;

/** A server that asks a service only after it has answered, and once more two seconds after a failure. */
const LATE_SERVER = `const { setTimeout: sleep } = require('node:timers/promises');
require('node:http').createServer(async (request, response) => {
	response.end('<title>x</title>');
	while (request.url === '/late' && !(await fetch(process.env.RATES_URL + '/rates')).ok) await sleep(2000);
}).listen(process.env.PORT);`;

describe('toRecord', () => {
	it('leaves out the screenshots and the whole text of each call, and keeps the rest', () => {
		const calls = [{ call: 'POST /a', sent: 'x', whole: 'xyz' }];
		const side = { runs: 3, calls, outcome: { text: 'a', png: Buffer.from('p'), calls } };
		const kept = [{ call: 'POST /a', sent: 'x' }];
		const recorded = { runs: 3, calls: kept, outcome: { text: 'a', calls: kept } };

		assert.deepEqual(toRecord({ base: side, head: side, same: true }), {
			base: recorded,
			head: recorded,
			same: true,
		});
		assert.deepEqual(toRecord({ base: { outcome: { text: 'a' } }, head: { outcome: { text: 'b' } } }), {
			base: { outcome: { text: 'a' } },
			head: { outcome: { text: 'b' } },
		});
	});
});

describe('playing a situation', () => {
	let example;

	before(async () => {
		example = await startExample();

		const { dir } = example.live.run;

		for (const [side, tries] of [
			['base', 1],
			['head', 3],
		]) {
			writeFileSync(join(dir, side, 'cli.cjs'), program(tries));
			writeFileSync(join(dir, side, 'server.cjs'), server(side === 'head'));
		}
	});

	after(() => example.stop());

	/** The example with settings of its own, and only the runs that have to be. */
	const liveWith = (app = {}, rest = {}) => ({
		...example.live,
		mayContinue: () => false,
		run: { ...example.live.run, ...rest, app: { ...example.live.run.app, ...app } },
	});

	/** A service that always answers, found by a variable. */
	const STEADY = { ...RATES, answers: [{ call: 'GET /rates', body: { cad: 1.4 } }] };

	for (const keeps of ['memory', 'file']) {
		it(`starts the server of a page anew for each run, without what an earlier one kept in a ${keeps}`, async () => {
			for (const side of ['base', 'head']) {
				writeFileSync(join(example.live.run.dir, side, 'page.cjs'), pageServer(keeps));
			}

			const live = liveWith({ kind: 'node', start: 'node page.cjs' });
			const { base, head } = await runCase(live, { title: 'x', page: { path: '/page' } }, [STEADY]);

			assert.deepEqual(
				[...base, ...head].map(({ calls }) => calls.length),
				[1, 1, 1, 1, 1, 1],
			);
		});
	}

	it('serves a page that uses a service by the command of the scene, also when it is the only one', async () => {
		for (const side of ['base', 'head']) {
			writeFileSync(join(example.live.run.dir, side, 'page.cjs'), pageServer('memory'));
		}

		for (const start of [null, 'node page.cjs']) {
			const scene = { about: 'one text', start: 'node page.cjs hooks', set: 'look("set")' };
			const live = liveWith({ kind: 'node', start }, { scene });
			const { head } = await runCase(live, { title: 'x', page: { path: '/page' } }, [STEADY]);

			assert.match(head[0].text, /"cad":1\.4.*set/s);
		}
	});

	for (const item of [{ page: { path: '/late' } }, { requests: [{ call: 'GET /late' }] }]) {
		it(`waits for the calls that a server makes after its answer, also a later retry: ${Object.keys(item)[0]}`, async () => {
			for (const side of ['base', 'head']) {
				writeFileSync(join(example.live.run.dir, side, 'late.cjs'), LATE_SERVER);
			}

			const live = liveWith({ kind: 'node', start: 'node late.cjs' });
			const { base, head } = await runCase(live, { title: 'x', ...item }, [RATES]);

			assert.deepEqual(
				[...base, ...head].map(({ calls }) => calls.map(({ status }) => status)),
				Array(6).fill([503, 200]),
			);
		});
	}

	it('leaves the port of a server out of what is printed', async () => {
		const command = `node -p "'at localhost:' + process.pid + ' and http://127.0.0.1:' + process.pid + '/a'"`;
		const { head } = await runCase(liveWith(), { title: 'x', command });

		assert.equal(head[0].text, 'at localhost and http://127.0.0.1/a');
	});

	it('fails when a stand-in could not send its answer', async () => {
		const answers = [{ call: 'GET /rates', headers: { 'x-note': 'a\nb' } }];

		await assert.rejects(
			runCase(liveWith(), { title: 'x', command: 'node cli.cjs' }, [{ ...RATES, answers }]),
			/the stand-in of "Rates" could not answer `GET \/rates`.* on the base commit$/,
		);
	});

	it('runs a command against the stand-in, and leaves no trace of it', async () => {
		const { base, head } = await runCase(liveWith(), { title: 'x', command: 'node cli.cjs' }, [RATES]);

		assert.deepEqual([base.length, head.length], [3, 3]);
		assert.deepEqual([base[0].exit, base[0].text, base[0].calls.length], [3, 'no rate', 1]);
		assert.deepEqual([head[1].exit, head[1].text], [0, 'rate 1.4 from [Rates] in .']);
		assert.deepEqual(
			head[1].calls.map(({ status, retry }) => [status, retry]),
			[
				[503, 0],
				[200, 1],
			],
		);
		assert.equal(existsSync(join(example.live.run.dir, 'head', 'left.txt')), false);
	});

	it('takes the answers of the situation first', async () => {
		const answers = [{ service: 'Rates', call: 'GET /rates', body: { cad: 2 } }];
		const { base } = await runCase(liveWith(), { title: 'x', command: 'node cli.cjs', answers }, [RATES]);

		assert.match(base[0].text, /^rate 2 /);
	});

	it('starts the server anew for the requests of each run', async () => {
		const requests = [{ call: 'GET /a' }, { call: 'POST /b', body: { x: 1 } }];
		const service = { ...RATES, answers: [{ call: 'GET /rates', body: { cad: 1.4 } }] };
		const live = liveWith({ kind: 'node', start: 'node server.cjs' });
		const { base, head } = await runCase(live, { title: 'x', requests }, [service]);

		assert.deepEqual([base[1].calls.length, head[1].calls.length], [2, 1]);
		assert.deepEqual(head[1].statuses, [200, 200]);
		assert.match(head[1].text, /^GET \/a: 200\n\{\n {2}"cad": 1\.4\n\}\n\nPOST \/b: 200/);
	});

	it('uses a page, and says what it shows', async () => {
		const page = { path: '/', steps: [{ action: 'click', selector: 'button' }] };
		const { base, head } = await runCase(liveWith(), { title: 'x', page }, [], ['#new', 'button.open']);

		assert.deepEqual(base[0].visible, { '#new': false, 'button.open': true });
		assert.deepEqual(head[0].visible, { '#new': true, 'button.open': true });
		assert.equal(head[0].text, 'MenuNew');
		assert.ok(head[0].png.length > 100);
		assert.equal(head[0].failed, undefined);
	});

	it('counts the files of a page once when it starts from a stored value', async () => {
		const page = {
			path: '/stored.html',
			steps: [{ action: 'store', value: 'seen=yes' }],
			loads: ['script'],
		};

		for (const side of ['base', 'head']) {
			writeFileSync(
				join(example.live.run.dir, side, 'stored.html'),
				'<title>x</title><p></p><script src="stored.js"></script>',
			);
			writeFileSync(
				join(example.live.run.dir, side, 'stored.js'),
				'document.querySelector("p").textContent = localStorage.seen;',
			);
		}

		const { head } = await runCase(liveWith(), { title: 'x', page });

		assert.equal(head[0].text, 'yes');
		assert.deepEqual(
			head[0].calls.map(({ path }) => path),
			['/stored.js'],
		);
	});

	it('refuses what can be about a real person before any message repeats it, also in a field of a page', async () => {
		const refusal = (where) => (error) => {
			assert.match(error.message, where);
			assert.doesNotMatch(error.message, /5678/);

			return true;
		};
		const call = `fetch(process.env.RATES_URL + '/rates/555-234-' + '5678')`;
		const fill = [{ action: 'fill', selector: '#phone', value: '555-234-5678' }];

		for (const side of ['base', 'head']) {
			writeFileSync(join(example.live.run.dir, side, 'form.html'), '<title>x</title><input id="phone">');
		}

		await assert.rejects(
			runCase(liveWith(), { title: 'Ask', command: `node -e "${call}"` }, [RATES]),
			refusal(/^what came out of "Ask" holds a phone number/),
		);
		await assert.rejects(
			runCase(liveWith(), { title: 'x', page: { path: '/form.html', steps: fill } }),
			refusal(/^the page at `\/form\.html` holds a phone number/),
		);

		const press = [{ action: 'click', selector: 'text=Call 555-234-5678' }];

		await assert.rejects(
			runCase(liveWith(), { title: 'Press', page: { path: '/', steps: press } }),
			refusal(/^the page at `\/` holds a phone number/),
		);
	});

	it('names the step that a page could not do', async () => {
		const page = { path: '/', steps: [{ action: 'press', selector: '#new', value: 'Tab' }] };
		const { base, head } = await runCase(liveWith(), { title: 'x', page });

		assert.match(base[0].failed.title, /^press #new/);
		assert.equal(head[0].failed, undefined);
	});

	it('refuses a call that nothing answers, and names it', async () => {
		await assert.rejects(
			runCase(liveWith(), { title: 'x', command: 'node cli.cjs' }, [{ ...RATES, answers: [{ call: 'GET /x' }] }]),
			/nothing answers `GET \/rates` of "Rates"; add it to its `answers`.* on the base commit$/,
		);
	});
});
