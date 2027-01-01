import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { listFiles } from '../project/list-files.mjs';
import { browserEnv, browserFolder, openPage, untilQuiet } from './browser.mjs';
import { visit } from './capture.mjs';

const VIEWPORT = { width: 400, height: 300 };

/** Matches a visible or unrecognized browser launch, and an attach to a running browser. */
const SHOWS_OR_ATTACHES =
	/\.launch(?!\(\{ headless: true, args: LAUNCH_ARGS \}\))|\.connect(?:OverCDP)?\b|\{[^}]*\b(?:launch|connect)\w*\b[^}]*\}\s*=|\[['"`](?:launch|connect)|headless(?:: |=)false|remote-debugging|chrome:\/\/|--headed\b/;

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

/** The scripts that name a window or an attach only to refuse it, and the tests of what they refuse. */
const REFUSES = [
	'lib/guard/judge-call.mjs',
	'lib/guard/judge-call.test.mjs',
	'lib/project/confine.test.mjs',
	'lib/pull-request/forms/checker.test.mjs',
	'lib/pull-request/risky-command.mjs',
	'lib/pull-request/risky-command.test.mjs',
];

describe('every script of the skill', () => {
	const SCRIPTS = resolve(import.meta.dirname, '../..');

	it('launches no browser with a window, and attaches to none that runs', () => {
		const scripts = listFiles(SCRIPTS).filter(
			(path) => /\.m?js$/.test(path) && path !== relative(SCRIPTS, import.meta.filename).replaceAll('\\', '/'),
		);

		assert.ok(scripts.includes('lib/browser/browser.mjs'));
		assert.deepEqual(
			scripts.filter((path) => SHOWS_OR_ATTACHES.test(readFileSync(join(SCRIPTS, path), 'utf8'))).toSorted(),
			REFUSES,
		);
	});

	it('gives no browser to a script that names a window to refuse it', () => {
		for (const path of REFUSES) {
			const code = readFileSync(join(SCRIPTS, path), 'utf8');

			assert.doesNotMatch(code, /from '[^']*(?:playwright|browser)|\bimport\(/, path);
		}

		for (const path of REFUSES.filter((name) => !name.endsWith('.test.mjs'))) {
			assert.doesNotMatch(readFileSync(join(SCRIPTS, path), 'utf8'), /child_process|processes\.mjs/, path);
		}
	});

	for (const code of [
		'chromium.launch()',
		'chromium.launch({ args: [] })',
		'chromium.launch({ headless: false })',
		'chromium.launch ({ headless: false })',
		'chromium.launch?.({ headless: false })',
		'chromium.launch({ headless: true && false })',
		'chromium.launch({ headless: true, ...{ headless: false } })',
		'chromium.launch({ headless: true, args: LAUNCH_ARGS, ...options })',
		'const start = chromium.launch;',
		"chromium.launchPersistentContext('/profile', { headless: true })",
		'chromium.launchServer({ headless: true })',
		"chromium.connect('ws://localhost:1')",
		"chromium.connect ('ws://localhost:1')",
		"chromium.connectOverCDP('http://localhost:9222')",
		"args: ['--remote-debugging-port=9222']",
		"page.goto('chrome://inspect')",
		"run('playwright test --headed')",
		'const { launch } = chromium;',
		'const { connectOverCDP: attach } = chromium;',
		"chromium['launch']()",
		"args: ['--headless=false']",
		'const options = { headless: false };',
	]) {
		it(`would find ${code}`, () => assert.match(code, SHOWS_OR_ATTACHES));
	}

	it('allows the launch of `openBrowser`', () => {
		assert.doesNotMatch('chromium.launch({ headless: true, args: LAUNCH_ARGS })', SHOWS_OR_ATTACHES);
	});
});

describe('the headless browser', () => {
	let browser;
	let server;
	let origin;

	before(async () => {
		browser = await openTestBrowser();
		server = await serve((request, response) => {
			if (request.url === '/') {
				response.setHeader('content-type', 'text/html');
				response.end(`<h1>Page</h1><img src="/missing.png"><img src="https://tracker.example.com/pixel.png">
					<script>console.warn('careful'); console.warn('jo@company.io'); fetch('https://api.example.com/').catch(() => {}); null.x</script>`);
			} else if (request.url === '/worker.js') {
				response.setHeader('content-type', 'text/javascript');
				response.end('');
			} else {
				response.writeHead(404).end();
			}
		});
		origin = server.url;
	});

	after(async () => {
		await Promise.all([browser?.close(), server?.stop()]);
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

	it('reaches every name of this computer, and still nothing outside with service workers allowed', async () => {
		const { page, log, close } = await openPage(browser, { viewport: VIEWPORT, serviceWorkers: true });
		const named = origin.replace(/localhost|127\.0\.0\.1/, 'panel.localhost');

		await visit(page, `${named}/`);

		const registered = await page.evaluate(async () => {
			const { active, installing, waiting } = await navigator.serviceWorker.register('/worker.js');

			return Boolean(active ?? installing ?? waiting);
		});

		assert.equal(await page.locator('h1').innerText(), 'Page');
		assert.equal(registered, true);
		assert.equal(
			await page.evaluate(() =>
				fetch('https://api.example.com/').then(
					() => 'reached',
					() => 'blocked',
				),
			),
			'blocked',
		);
		await close();
		assert.ok(
			log.blocked.every((host) => host.endsWith('.example.com')),
			log.blocked.join(),
		);
	});

	it('leaves nothing open when a page cannot open', async () => {
		const { newContext } = browser;

		browser.newContext = async (options) =>
			Object.assign(await newContext.call(browser, options), {
				newPage: async () => {
					throw new Error('no room for another page');
				},
			});

		try {
			await assert.rejects(openPage(browser, { viewport: VIEWPORT }), /no room/);
			assert.equal(browser.contexts().length, 0);
		} finally {
			browser.newContext = newContext;
		}
	});

	it('agrees to what a page asks in a dialog, and records it', async () => {
		const { page, log, close } = await openPage(browser, { viewport: { width: 400, height: 300 } });

		try {
			await page.setContent('<button onclick="this.textContent = confirm(\'Delete it?\')">Delete</button>');
			await page.click('button');
			assert.equal(await page.textContent('button'), 'true');
			assert.deepEqual(log.console, [{ level: 'dialog', text: 'confirm: Delete it?', location: '' }]);
		} finally {
			await close();
		}
	});

	it('takes the text that a page suggests for a prompt, and hides a private value in what it asks', async () => {
		const { page, log, close } = await openPage(browser, { viewport: VIEWPORT });

		try {
			await page.setContent(
				`<button onclick="this.textContent = prompt('Send to jo@company.io?', 'later')">Ask</button>`,
			);
			await page.click('button');
			assert.equal(await page.textContent('button'), 'later');
			assert.deepEqual(log.console, [{ level: 'dialog', text: 'prompt: Send to [REDACTED]?', location: '' }]);
		} finally {
			await close();
		}
	});

	it('records that a dialog got no answer when its page closes', async () => {
		const { page, log, close } = await openPage(browser, { viewport: VIEWPORT });

		page.prependListener('dialog', () => page.close());
		await page.evaluate(() => void setTimeout(() => alert('Bye')));
		await page.waitForEvent('close');

		const waitUntil = Date.now() + 5000;

		// The answer fails only after the page is gone.
		while (log.console.length < 2 && Date.now() < waitUntil) {
			await new Promise((done) => setTimeout(done, 10));
		}

		await close();
		assert.deepEqual(
			log.console.map(({ level, text }) => [level, text.split(': ').slice(0, 1)[0]]),
			[
				['dialog', 'alert'],
				['dialog', 'alert got no answer'],
			],
		);
	});

	it('counts a page as quiet with an open event stream, and waits for a request up to the limit', async () => {
		const site = await serve((request, response) => {
			if (request.url === '/stream') {
				response.writeHead(200, { 'content-type': 'text/event-stream' }).write(': open\n\n');
			} else if (request.url === '/') {
				response.setHeader('content-type', 'text/html').end('<title>x</title>');
			}
		});
		const { page, close } = await openPage(browser, { viewport: VIEWPORT });
		const waited = async () => {
			const started = performance.now();

			await untilQuiet(page, 1500);

			return performance.now() - started;
		};

		await page.goto(`${site.url}/`);
		await page.evaluate(() => new Promise((done) => (new EventSource('/stream').onopen = done)));
		assert.ok((await waited()) < 1200);
		await page.evaluate(() => void fetch('/hangs'));
		assert.ok((await waited()) >= 1500);
		await close();
		await site.stop();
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
