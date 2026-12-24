import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { measurePage } from './measure-page.mjs';

const MEGABYTE = 1_000_000;

let browser;
let server;
let origin;

/** Returns a page whose button makes scripts keep `count` more objects, and asks for data `calls` times. */
const page = (count, calls) => `<!doctype html><h1>Hello</h1><link rel="stylesheet" href="https://example.com/a.css">
	<button onclick="window.kept = Array.from({ length: ${count} }, (_, i) => ({ i }));
		for (let i = 0; i < ${calls}; i += 1) fetch('/data?' + i)">Fill</button>`;

before(async () => {
	browser = await openTestBrowser();
	server = await serve((request, response) => {
		if (request.url.startsWith('/data')) {
			response.end('x'.repeat(100));
		} else {
			const isHead = request.url === '/head/';

			response.setHeader('content-type', 'text/html');
			response.end(isHead ? page(300_000, 1) : page(1, 4));
		}
	});
	origin = server.url;
});

after(() => Promise.all([browser?.close(), server?.stop()]));

describe('measurePage', () => {
	it('measures paint, work, network calls, and the memory that is left after the steps', async () => {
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
				'Network calls, loading',
				'Network calls, using the page',
				'Data calls, using the page',
				'Received, using the page',
				'JavaScript memory',
			],
		);
		assert.ok(series.every(({ group }) => group === 'The page `/`'));
		assert.ok(series.every(({ base, head }) => base.length === 5 && head.length === 5));
		assert.deepEqual(
			series.slice(3, 7).map(({ base, head }) => [base[0], head[0]]),
			[
				[2, 2],
				[4, 1],
				[4, 1],
				[400, 100],
			],
		);
		assert.ok(Math.min(...memory.head) > Math.max(...memory.base) + 3 * MEGABYTE);
	});

	it('leaves out what the steps cost when there are none', async () => {
		const series = await measurePage(browser, { base: origin, head: origin }, { path: '/', steps: [] });

		assert.ok(series.every(({ name }) => !name.includes('using the page') && !name.startsWith('Data calls')));
	});

	it('says which step failed', async () => {
		const steps = [{ action: 'press', value: 'NoSuchKey' }];

		await assert.rejects(
			measurePage(browser, { base: origin, head: origin }, { path: '/', steps }),
			/`press "NoSuchKey"` failed: .* on the base commit/,
		);
	});
});
