// Installs and drives Chromium's headless shell, a build that has no window to show. The browser
// reaches localhost and nothing else.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { run } from '../core/processes/processes.mjs';
import { cacheDir } from '../core/run-state.mjs';
import { RUNTIME_SOURCE, runtimeDir } from '../core/runtime.mjs';
import { redact } from '../core/text/guard.mjs';

/** Resolves every name but localhost to nothing, which also stops requests that a route handler does not see. */
const LAUNCH_ARGS = [
	'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost, EXCLUDE 127.0.0.1',
];

/** The names of this computer. An editor can serve each of its panels from a name of its own under `localhost`. */
const LOCAL_HOST = /^(?:(?:[\w-]+\.)*localhost|127\.0\.0\.1|\[::1\])$/;

/**
 * Tells Playwright to keep its browser in the folder that `CREATE_PR_ARTIFACTS_CACHE` names. Without it, the browser
 * is in the folder that every Playwright on this computer shares, which saves a download.
 *
 * @param {NodeJS.ProcessEnv} [env] Environment to read. A folder that it already names for Playwright is kept.
 * @returns {Record<string, string>} The variable to add, or none.
 */
export function browserFolder(env = process.env) {
	return env.CREATE_PR_ARTIFACTS_CACHE && !env.PLAYWRIGHT_BROWSERS_PATH
		? { PLAYWRIGHT_BROWSERS_PATH: join(cacheDir(env), 'browsers') }
		: {};
}

/**
 * Lets a command that runs in a home folder of its own find the installed browser.
 *
 * @returns {Record<string, string>} The variables to add.
 */
export function browserEnv() {
	let folder = loadLibrary().chromium.executablePath();

	while (basename(folder) && !/^chromium[_-]/.test(basename(folder))) {
		folder = dirname(folder);
	}

	return { CREATE_PR_ARTIFACTS_CACHE: cacheDir(), PLAYWRIGHT_BROWSERS_PATH: dirname(folder) };
}

/** Loads the browser library from the cache, or returns null when it is not installed. */
function loadLibrary() {
	const manifest = join(runtimeDir(), 'package.json');

	if (!existsSync(join(runtimeDir(), 'node_modules'))) {
		return null;
	}

	// The library reads its folder once, when it loads.
	Object.assign(process.env, browserFolder());

	return createRequire(manifest)('playwright-core');
}

/**
 * Starts the headless browser.
 *
 * @returns {Promise<import('playwright-core').Browser | null>} The browser, or `null` when it is not
 *     installed yet.
 */
export async function openBrowser() {
	const library = loadLibrary();

	if (!library) {
		return null;
	}

	try {
		return await library.chromium.launch({ headless: true, args: LAUNCH_ARGS });
	} catch (error) {
		if (/Executable doesn't exist/.test(error.message)) {
			return null;
		}

		throw new CliError(`The headless browser did not start:\n${error.message}`, EXIT.missingTool);
	}
}

/**
 * Installs the packages of the bundled lockfile, then the headless shell and the video encoder of the browser library.
 * An existing copy of either is reused, and no other tool's browser is removed.
 *
 * @param {(line: string) => void} report Receives progress for a person to read.
 */
export async function installBrowser(report) {
	const dir = runtimeDir();

	mkdirSync(dir, { recursive: true });

	for (const file of ['package.json', 'package-lock.json']) {
		copyFileSync(join(RUNTIME_SOURCE, file), join(dir, file));
	}

	for (const [label, command] of [
		['the browser library and the code highlighter', 'npm ci --ignore-scripts --no-audit --no-fund'],
		['the headless browser', 'npm exec --offline -- playwright-core install chromium --only-shell --no-remove'],
	]) {
		report(`Installing ${label}...`);

		const { status, stdout, stderr } = await run(command, [], {
			cwd: dir,
			env: { ...process.env, ...browserFolder() },
			shell: true,
		});

		if (status !== 0) {
			throw new CliError(
				`Could not install ${label}:\n${(stderr.trim() || stdout).split('\n').slice(-8).join('\n')}`,
			);
		}
	}
}

/**
 * What a page did while it was open.
 *
 * @typedef {object} PageLog
 * @property {{ level: string, text: string, location: string }[]} console Errors, warnings, and what the page asked in a dialog.
 * @property {{ method: string, path: string, status: number, ok: boolean }[]} requests Finished local requests; a status of 0 means no answer.
 * @property {string[]} blocked Hosts the page tried to reach and could not.
 */

/** What Playwright prints on a page whose service worker it blocks, which is not the page's own message. */
const OWN_WARNING = 'Service Worker registration blocked by Playwright';

/** Makes every random value of a page the same on each load. Runs inside the page, before its scripts. */
function seedRandom() {
	// The mulberry32 generator.
	const generator = (state) => () => {
		state = (state + 0x6d2b79f5) | 0;

		let mixed = Math.imul(state ^ (state >>> 15), 1 | state);

		mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

		return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
	};
	const next = generator(2);
	const fill = (array) => {
		const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);

		bytes.forEach((_, index) => (bytes[index] = next() * 256));

		return array;
	};

	Math.random = generator(1);
	crypto.getRandomValues = fill;

	if (crypto.randomUUID) {
		crypto.randomUUID = () => {
			const hex = [...fill(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

			return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
		};
	}
}

/** The browser contexts whose pages act as a phone. */
const phones = new WeakSet();

/**
 * Returns whether a page acts as a phone, which is touched and has no mouse.
 *
 * @param {import('playwright-core').Page} page A page that {@link openPage} opened.
 */
export const usesTouch = (page) => phones.has(page.context());

/** Returns whether an address stays on this computer or inside the page. */
function isLocal(url) {
	return /^(?:data|blob|about):/.test(url) || LOCAL_HOST.test(new URL(url).hostname);
}

/**
 * Opens a page in a fresh browser context. Every page gets the same random numbers, so that random
 * decoration looks the same on both commits.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {object} options
 * @param {{ width: number, height: number }} options.viewport Page size.
 * @param {boolean} [options.mobile] Whether to act as a touch device.
 * @param {'light' | 'dark'} [options.colorScheme] The preference the page sees.
 * @param {boolean} [options.motion] Whether to keep animation, which a recording needs.
 * @param {boolean} [options.serviceWorkers] Whether the page may use service workers, without which some editors do not
 *     load their panels.
 * @returns {Promise<{ page: import('playwright-core').Page, log: PageLog, close: () => Promise<void> }>}
 *     The page, what it does from now on, and how to close it.
 */
export async function openPage(
	browser,
	{ viewport, mobile = false, colorScheme = 'light', motion = false, serviceWorkers = false },
) {
	const context = await browser.newContext({
		viewport,
		colorScheme,
		isMobile: mobile,
		hasTouch: mobile,
		deviceScaleFactor: 1,
		locale: 'en-US',
		timezoneId: 'UTC',
		reducedMotion: motion ? 'no-preference' : 'reduce',
		serviceWorkers: serviceWorkers ? 'allow' : 'block',
	});
	const log = { console: [], requests: [], blocked: [] };

	if (mobile) {
		phones.add(context);
	}

	try {
		await context.addInitScript(seedRandom);
		await blockOutside(context, log);

		const page = await context.newPage();

		watch(page, log);
		trackTraffic(page);
		agreeToDialogs(page, log);

		return { page, log, close: () => context.close() };
	} catch (error) {
		await context.close();

		throw error;
	}
}

/** Keeps the pages of a context from reaching anything outside this computer, and records in `log` what they tried. */
async function blockOutside(context, log) {
	await context.route(
		(url) => !isLocal(url.href),
		(route) => {
			log.blocked.push(new URL(route.request().url()).hostname);

			return route.abort();
		},
	);
	await context.routeWebSocket(
		(url) => !LOCAL_HOST.test(url.hostname),
		(socket) => {
			log.blocked.push(new URL(socket.url()).hostname);

			return socket.close();
		},
	);
}

/** How long no request may start or end before a page is quiet. */
const QUIET_MS = 500;

/** How long to wait before looking at the requests again. */
const LOOK_MS = 50;

/** The requests of each page that are open, and when one last started or ended. */
const traffic = new WeakMap();

/** Keeps track of the open requests of a page. A stream of events stays open for good, so it is left out. */
function trackTraffic(page) {
	const state = { open: new Set(), changedAt: performance.now() };
	const change = (act) => (request) => {
		if (request.resourceType() !== 'eventsource') {
			act(request);
			state.changedAt = performance.now();
		}
	};

	traffic.set(page, state);
	page.on(
		'request',
		change((request) => state.open.add(request)),
	);

	for (const ending of ['requestfinished', 'requestfailed']) {
		page.on(
			ending,
			change((request) => state.open.delete(request)),
		);
	}
}

/**
 * Waits until a page has no open request, and has started none for a moment. The browser library waits for that only once,
 * after a page has loaded.
 *
 * @param {import('playwright-core').Page} page A page. One that {@link openPage} did not open counts as quiet.
 * @param {number} limitMs The longest to wait.
 */
export async function untilQuiet(page, limitMs) {
	const started = performance.now();
	const state = traffic.get(page);
	const isQuiet = () => state.open.size === 0 && performance.now() - Math.max(started, state.changedAt) >= QUIET_MS;

	while (state && !isQuiet() && performance.now() - started < limitMs) {
		await page.waitForTimeout(LOOK_MS);
	}
}

/**
 * Agrees to every dialog of a page, as a person does who goes on, and records what it asked, or why it got no answer. A field
 * keeps the text that the page suggests.
 */
function agreeToDialogs(page, log) {
	page.on('dialog', async (dialog) => {
		log.console.push({
			level: 'dialog',
			text: redact(`${dialog.type()}: ${dialog.message()}`).text,
			location: '',
		});

		try {
			await dialog.accept(dialog.defaultValue());
		} catch (error) {
			log.console.push({
				level: page.isClosed() ? 'dialog' : 'error',
				text: redact(`${dialog.type()} got no answer: ${error.message}`).text,
				location: '',
			});
		}
	});
}

/** Records a page's console problems and finished requests in `log`, without private values. */
function watch(page, log) {
	const statuses = new WeakMap();

	page.on('response', (response) => statuses.set(response.request(), response.status()));
	page.on('console', (message) => {
		const { url, lineNumber } = message.location();

		// A blocked request is counted in `blocked`, so the error the browser prints for it is left out here.
		if (
			['error', 'warning'].includes(message.type()) &&
			!(url && !isLocal(url)) &&
			message.text() !== OWN_WARNING
		) {
			log.console.push({
				level: message.type(),
				text: redact(message.text()).text,
				location: url ? `${pathOf(url)}:${lineNumber}` : '',
			});
		}
	});
	page.on('pageerror', (error) =>
		log.console.push({ level: 'error', text: redact(error.message).text, location: '' }),
	);
	page.on('requestfailed', (request) => {
		if (
			/^http/.test(request.url()) &&
			isLocal(request.url()) &&
			request.failure()?.errorText !== 'net::ERR_ABORTED'
		) {
			log.requests.push({ ...describeRequest(request), status: 0, ok: false });
		}
	});
	page.on('requestfinished', (request) => {
		if (/^http/.test(request.url())) {
			const status = statuses.get(request) ?? 0;

			log.requests.push({ ...describeRequest(request), status, ok: status > 0 && status < 400 });
		}
	});
}

/** Returns the parts of a request a report shows. */
function describeRequest(request) {
	return { method: request.method(), path: pathOf(request.url()) };
}

/** Returns an address without its origin and private values, cut to 120 characters. */
function pathOf(url) {
	const { pathname, search } = new URL(url);

	return redact(`${pathname}${search}`).text.slice(0, 120);
}
