import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { browserEnv, browserFolder, openBrowser, openPage } from './browser.mjs';
import { visit } from './capture.mjs';

const VIEWPORT = { width: 400, height: 300 };

describe('browserFolder', () => {
	it('follows the cache folder that the user names, unless they name one for Playwright', () => {
		const inCache = { PLAYWRIGHT_BROWSERS_PATH: join(resolve('/mine'), 'browsers') };

		assert.deepEqual(browserFolder({}), {});
		assert.deepEqual(browserFolder({ CREATE_PR_ARTIFACTS_CACHE: '/mine' }), inCache);
		assert.deepEqual(browserFolder({ CREATE_PR_ARTIFACTS_CACHE: '/mine', PLAYWRIGHT_BROWSERS_PATH: '/other' }), {});
	});
});

describe('browserEnv', () => {
	it('names the folder that holds the installed browser', () => {
		const names = readdirSync(browserEnv().PLAYWRIGHT_BROWSERS_PATH);

		assert.ok(names.some((name) => name.startsWith('chromium_headless_shell-')));
	});
});

describe('the headless browser', () => {
	let browser;
	let server;
	let origin;

	before(async () => {
		browser = await openBrowser();
		assert.ok(browser, 'run `create-pr-artifacts.mjs setup --yes` before these tests');
		server = createServer((request, response) => {
			if (request.url === '/') {
				response.setHeader('content-type', 'text/html');
				response.end(`<h1>Page</h1><img src="/missing.png"><img src="https://tracker.example.com/pixel.png">
					<script>console.warn('careful'); console.warn('jo@company.io'); fetch('https://api.example.com/').catch(() => {}); null.x</script>`);
			} else {
				response.writeHead(404).end();
			}
		});
		await new Promise((done) => server.listen(0, '127.0.0.1', done));
		origin = `http://localhost:${server.address().port}`;
	});

	after(async () => {
		await browser?.close();
		server?.close();
	});

	it('gives every page load the same random numbers', async () => {
		const read = async () => {
			const { page, close } = await openPage(browser, { viewport: VIEWPORT });

			const numbers = await page.evaluate(() => Array.from({ length: 50 }, () => Math.random()));
			const secure = await page.evaluate(() => [...crypto.getRandomValues(new Uint32Array(4))]);

			await close();

			return { numbers, secure };
		};
		const [first, second] = [await read(), await read()];

		assert.deepEqual(first, second);
		assert.equal(new Set(first.numbers).size, 50);
		assert.equal(new Set(first.secure).size, 4);
		assert.ok(first.numbers.every((number) => number >= 0 && number < 1));
	});

	it('gives a page different identifiers that repeat on the next load', async () => {
		const read = async () => {
			const { page, close } = await openPage(browser, { viewport: VIEWPORT });

			await visit(page, `${origin}/`);

			const ids = await page.evaluate(() => [crypto.randomUUID(), crypto.randomUUID()]);

			await close();

			return ids;
		};
		const [first, second] = [await read(), await read()];

		assert.deepEqual(first, second);
		assert.notEqual(first[0], first[1]);
		assert.match(first[0], /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-8[\da-f]{3}-[\da-f]{12}$/);
	});

	it('leaves out the warning it causes by blocking a service worker', async () => {
		const { page, log, close } = await openPage(browser, { viewport: VIEWPORT });

		await visit(page, `${origin}/`);
		await page.evaluate(() => navigator.serviceWorker.register('/sw.js').catch(() => {}));
		await close();

		assert.ok(!log.console.some(({ text }) => /Playwright/.test(text)));
	});

	it('runs headless', async () => {
		const { page, close } = await openPage(browser, { viewport: VIEWPORT });

		assert.match(await page.evaluate(() => navigator.userAgent), /HeadlessChrome/);
		await close();
	});

	it('records local problems, and blocks and counts everything outside this computer', async () => {
		const { page, log, close } = await openPage(browser, { viewport: VIEWPORT });

		await visit(page, `${origin}/`);
		await close();

		assert.deepEqual(log.blocked.sort(), ['api.example.com', 'tracker.example.com']);
		assert.ok(log.requests.some(({ path, status, ok }) => path === '/missing.png' && status === 404 && !ok));
		assert.ok(log.console.some(({ level, text }) => level === 'warning' && text === 'careful'));
		assert.ok(log.console.some(({ level, text }) => level === 'error' && /null/.test(text)));
		assert.ok(log.console.some(({ text }) => text === '[REDACTED]'));
		assert.ok(!log.console.some(({ text }) => /example\.com/.test(text)));
	});

	it('gives each page a context of its own', async () => {
		const first = await openPage(browser, { viewport: VIEWPORT });

		await visit(first.page, `${origin}/`);
		await first.page.evaluate(() => localStorage.setItem('seen', 'yes'));

		const second = await openPage(browser, { viewport: VIEWPORT, colorScheme: 'dark' });

		await visit(second.page, `${origin}/`);

		assert.equal(await second.page.evaluate(() => localStorage.getItem('seen')), null);
		assert.equal(await second.page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches), true);
		await Promise.all([first.close(), second.close()]);
	});
});
