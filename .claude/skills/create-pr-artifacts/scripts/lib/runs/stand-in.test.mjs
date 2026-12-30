import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { openPage } from '../browser/browser.mjs';
import { StandIns } from './stand-in.mjs';

const RATES = {
	name: 'Rates',
	kind: 'third-party',
	env: { RATES_URL: '{url}/v1', RATES_REGION: 'here' },
	hosts: ['rates.example.com'],
	answers: [
		{ call: 'GET /v1/rates*', status: 503, times: 1 },
		{ call: 'GET /v1/rates*', body: { cad: 1.4 } },
		{ call: 'POST /v1/orders', status: 201, body: 'made' },
		{ call: 'GET /v1/slow', afterMs: 2000 },
		{ call: 'GET /v1/gone', drops: true },
	],
};

/** Two texts of one length that differ only after what is kept of them. */
const LONG_TEXTS = [`${'x'.repeat(700)}1`, `${'x'.repeat(700)}2`];

/** Checks that two calls are told apart by the end of what they send, which is not kept. */
function assertToldApart([one, other]) {
	assert.equal(one.sent, other.sent);
	assert.equal(one.bytesSent, other.bytesSent);
	assert.notEqual(one.content, other.content);
}

/** Waits until something is so. */
async function until(isSo) {
	while (!isSo()) {
		await sleep(5);
	}
}

/** Starts the stand-ins of some services, and stops them after the work. */
async function withStandIns(services, work) {
	const standIns = new StandIns(services);

	await standIns.start();

	try {
		return await work(standIns, standIns.env.RATES_URL);
	} finally {
		await standIns.stop();
	}
}

describe('the stand-in of a service', () => {
	it('answers in the order of the list, and starts over for the next run', () =>
		withStandIns([RATES], async (standIns, url) => {
			const ask = async () => (await fetch(`${url}/rates?day=1`)).status;

			assert.deepEqual([await ask(), await ask(), await ask()], [503, 200, 200]);
			standIns.begin();
			assert.equal(await ask(), 503);
			assert.deepEqual(
				standIns.calls.map(({ service, method, path, status, ended }) => [
					service,
					method,
					path,
					status,
					ended,
				]),
				[['Rates', 'GET', '/v1/rates?day=1', 503, 'answered']],
			);
		}));

	it('puts the answers of a situation before the usual ones', () =>
		withStandIns([RATES], async (standIns, url) => {
			standIns.begin([{ service: 'Rates', call: '* /v1/rates', body: { cad: 2 } }]);
			assert.deepEqual(await (await fetch(`${url}/rates`)).json(), { cad: 2 });
		}));

	it('gives the project its address, and the other variables as they are', () =>
		withStandIns([RATES], async (standIns, url) => {
			assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/v1$/);
			assert.equal(standIns.env.RATES_REGION, 'here');
			assert.equal(standIns.nameAddresses(`asked ${url}/rates`), 'asked [Rates]/v1/rates');
		}));

	it('writes down what a call sends, and hides what is private in it', () =>
		withStandIns([RATES], async (standIns, url) => {
			await fetch(`${url}/orders`, {
				method: 'POST',
				body: '{"id":7}',
				headers: { Authorization: 'Bearer abc', 'Idempotency-Key': 'k1', 'X-Trace': 't1' },
			});

			const [call] = standIns.calls;

			assert.equal(call.sent, '{"id":7}');
			assert.equal(call.bytesSent, 8);
			assert.deepEqual(call.headers, { authorization: 'given', 'idempotency-key': 'given', 'x-trace': 't1' });
		}));

	it('keeps every call open for the same time, so that those made together overlap', () =>
		withStandIns([RATES], async (standIns, url) => {
			await Promise.all([fetch(`${url}/rates?day=1`), fetch(`${url}/orders`, { method: 'POST' })]);

			const lasted = standIns.calls.map(({ start, end }) => end - start);

			assert.ok(standIns.calls[1].start < standIns.calls[0].end);
			assert.ok(Math.min(...lasted) >= 45, lasted.join());
		}));

	it('tells calls apart by the end of a long address', () =>
		withStandIns([RATES], async (standIns, url) => {
			const start = `${url}/rates?q=${'word+'.repeat(100)}`;

			await fetch(`${start}1`);
			await fetch(`${start}2`);
			assert.deepEqual(
				standIns.calls.map(({ path }) => path.at(-1)),
				['1', '2'],
			);
		}));

	it('tells calls apart by the end of a long text that they send', () =>
		withStandIns([RATES], async (standIns, url) => {
			for (const body of LONG_TEXTS) {
				await fetch(`${url}/orders`, { method: 'POST', body });
			}

			assertToldApart(standIns.calls);
		}));

	it('keeps all of a long text for a comparison, without what is private in it', () =>
		withStandIns([RATES], async (standIns, url) => {
			const body = `${LONG_TEXTS[0]} person@company.io`;

			await fetch(`${url}/orders`, { method: 'POST', body });
			assert.equal(standIns.calls[0].whole, `${LONG_TEXTS[0]} [REDACTED]`);
		}));

	it('sends the type that an answer gives, however its name is written', () =>
		withStandIns([RATES], async (standIns, url) => {
			standIns.begin([
				{ service: 'Rates', call: '* /v1/rates', body: 'a,b', headers: { 'Content-Type': 'text/csv' } },
			]);
			assert.equal((await fetch(`${url}/rates`)).headers.get('content-type'), 'text/csv');
		}));

	it('tells a dropped connection from a caller that stopped waiting', { timeout: 20_000 }, () =>
		withStandIns([RATES], async (standIns, url) => {
			const caller = new AbortController();

			await assert.rejects(fetch(`${url}/gone`));

			const waiting = assert.rejects(fetch(`${url}/slow`, { signal: caller.signal }));

			await until(() => standIns.calls.length === 2);
			caller.abort();
			await waiting;
			await until(() => !Number.isNaN(standIns.calls[1].end));
			assert.deepEqual(
				standIns.calls.map(({ status, ended }) => [status, ended]),
				[
					[0, 'dropped'],
					[0, 'left'],
				],
			);
			assert.ok(standIns.calls[1].end - standIns.calls[1].start < 1000);
		}),
	);

	it('keeps the reason when it cannot send an answer, and leaves no caller waiting', () => {
		const answers = [{ call: 'GET /v1/bad', headers: { 'x-note': 'a\nb' } }];

		return withStandIns([{ ...RATES, answers }], async (standIns, url) => {
			await assert.rejects(fetch(`${url}/bad`, { signal: AbortSignal.timeout(2000) }), { name: 'TypeError' });
			assert.throws(() => standIns.requireNoFailure(), {
				name: 'CliError',
				message: /the stand-in of "Rates" could not answer `GET \/v1\/bad`: .*x-note/,
			});
		});
	});

	it('marks a call that nothing says how to answer', () =>
		withStandIns([RATES], async (standIns, url) => {
			assert.equal((await fetch(`${url}/other`)).status, 501);
			assert.equal(standIns.calls[0].isUnknown, true);
		}));
});

describe('the stand-ins of a page', () => {
	let browser;
	let site;

	before(async () => {
		browser = await openTestBrowser();
		site = await serve((request, response) => {
			response.setHeader('content-type', request.url === '/' ? 'text/html' : 'application/json');
			response.end(request.url === '/' ? '<title>x</title><img src="/logo-a1b2c3d4.png">' : '{"from":"server"}');
		});
	});

	after(async () => {
		await browser.close();
		await site.stop();
	});

	/** Opens the page with stand-ins, and runs some code in it. */
	async function inPage(services, code, loads) {
		const standIns = new StandIns(services);
		const { page, close } = await openPage(browser, { viewport: { width: 400, height: 300 } });

		try {
			await standIns.watch(page, site.url, loads);
			await page.goto(site.url);

			return { result: await page.evaluate(code), calls: standIns.calls };
		} finally {
			await close();
		}
	}

	it('tells calls of a page apart by the end of a long text that they send', async () => {
		const send = `(async () => {
			for (const body of ${JSON.stringify(LONG_TEXTS)}) {
				await fetch('https://rates.example.com/v1/orders', { method: 'POST', body });
			}
		})()`;

		assertToldApart((await inPage([RATES], send)).calls);
	});

	it('plays a service on another host, which the page never reaches', async () => {
		const { result, calls } = await inPage([RATES], async () => {
			const first = await fetch('https://rates.example.com/v1/rates');
			const second = await fetch('https://rates.example.com/v1/rates');

			return [first.status, await second.json()];
		});

		assert.deepEqual(result, [503, { cad: 1.4 }]);
		assert.deepEqual(
			calls.map(({ service, path, status }) => [service, path, status]),
			[
				['Rates', '/v1/rates', 503],
				['Rates', '/v1/rates', 200],
			],
		);
	});

	it('writes down what a page asks of its own server, and answers only what the data says', async () => {
		const own = { name: 'API', kind: 'own', answers: [{ call: 'GET /api/list.json', body: { from: 'stand-in' } }] };
		const { result, calls } = await inPage([own], async () => {
			const ask = async (path) => (await (await fetch(path)).json()).from;

			return [await ask('/api/list.json'), await ask('/api/other')];
		});

		assert.deepEqual(result, ['stand-in', 'server']);
		assert.deepEqual(
			calls.map(({ service, path, status, ended }) => [service, path, status, ended]),
			[
				['API', '/api/list.json', 200, 'answered'],
				['API', '/api/other', 200, 'answered'],
			],
		);
	});

	it('tells data apart whose addresses differ only in what looks like a hash', async () => {
		const { calls } = await inPage([], () =>
			Promise.all([fetch('/report-20240101.json'), fetch('/report-20240201.json')]).then(() => null),
		);

		assert.deepEqual(calls.map(({ path }) => path).toSorted(), ['/report-20240101.json', '/report-20240201.json']);
	});

	it('counts other files only when asked, and without the hash of their build', async () => {
		assert.deepEqual((await inPage([], () => 1)).calls, []);
		assert.deepEqual(
			(await inPage([], () => 1, ['image'])).calls.map(({ service, path }) => [service, path]),
			[["The project's own server", '/logo-*.png']],
		);
	});
});
