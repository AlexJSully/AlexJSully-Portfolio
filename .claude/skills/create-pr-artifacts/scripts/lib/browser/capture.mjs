// Opens a page, follows the steps that lead to one state of it, and takes a screenshot.
import { CliError } from '../core/cli-error.mjs';
import { redact } from '../core/guard.mjs';
import { openPage } from './browser.mjs';
import { coverEmails } from './cover-emails.mjs';

/** The two sizes every visual state is captured at, which match GitHub's own example. */
export const VIEWPORTS = {
	desktop: { width: 1280, height: 800 },
	mobile: { width: 390, height: 844 },
};

/** The longest one step may wait for its element, on a page that has already settled. */
export const STEP_TIMEOUT_MS = 5000;

/** The longest a page may take to load. */
const LOAD_LIMIT_MS = 60_000;

/** The longest to wait for a page's own requests to settle, since some pages never go quiet. */
const QUIET_TIMEOUT_MS = 3000;

/** How long nothing may scroll before a page counts as still, and the longest to wait for that. */
const STILL = { quietMs: 150, limitMs: 3000 };

/** How long the page may take to finish painting after the last step. */
const PAINT_MS = 250;

/**
 * One step towards a state.
 *
 * @typedef {object} Step
 * @property {string} action One of the names in {@link ACTIONS}.
 * @property {string} [selector] Playwright selector of the element, for example `role=button[name="Send"]`.
 * @property {string} [value] Text to type, key to press, milliseconds to wait, or `key=value` to store.
 * @property {keyof typeof VIEWPORTS} [on] The only size that needs the step; every size does without it.
 */

/** Puts `key=value` in the page's local storage and loads the page again, so that its scripts start with it. */
async function store(page, { value }) {
	const split = value.indexOf('=');

	await page.evaluate(
		([key, text]) => localStorage.setItem(key, text),
		[value.slice(0, split), value.slice(split + 1)],
	);
	await page.reload({ waitUntil: 'load' });
	await settle(page);
}

/** What each action does. The first element that matches is used when a selector matches several. */
const ACTIONS = {
	click: (page, { selector }) => page.locator(selector).first().click(),
	hover: (page, { selector }) => page.locator(selector).first().hover(),
	focus: (page, { selector }) => page.locator(selector).first().focus(),
	scrollTo: (page, { selector }) => page.locator(selector).first().scrollIntoViewIfNeeded(),
	fill: (page, { selector, value }) => page.locator(selector).first().fill(value),
	select: (page, { selector, value }) => page.locator(selector).first().selectOption(value),
	waitFor: (page, { selector }) => page.locator(selector).first().waitFor(),
	press: (page, { selector, value }) =>
		selector ? page.locator(selector).first().press(value) : page.keyboard.press(value),
	wait: (page, { value }) => page.waitForTimeout(Number(value)),
	store,
};

/** Names of the actions a step may use. */
export const ACTION_NAMES = Object.keys(ACTIONS);

/** Describes a step for a person, for example `click role=button[name="Send"]`. */
export function describeStep({ action, selector, value, on }) {
	if (action === 'store') {
		return `store a value for ${JSON.stringify(value.split('=')[0])} and load the page again`;
	}

	const only = { mobile: '(phone only)', desktop: '(desktop only)' }[on];

	return [action, selector, value === undefined ? '' : JSON.stringify(value), only].filter(Boolean).join(' ');
}

/**
 * Says that a page started from values the data file put in its local storage, so that no reader takes them for real.
 *
 * @param {Step[]} steps The steps.
 * @returns {string} The sentence, with each key in backticks, or an empty string when no step stores a value.
 */
export function describeStored(steps) {
	const keys = steps.filter(({ action }) => action === 'store').map(({ value }) => `\`${value.split('=')[0]}\``);

	return keys.length > 0
		? `The page starts from made-up saved data (${keys.join(', ')}), so names and numbers from it are not real. The page that shows them is.`
		: '';
}

/**
 * Opens an address and waits for it to load, for its fonts, and for its requests to settle.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {string} url Address on localhost.
 * @returns {Promise<number>} Status of the answer.
 * @throws {CliError} When it does not load.
 */
export async function visit(page, url) {
	page.setDefaultTimeout(STEP_TIMEOUT_MS);

	try {
		const response = await page.goto(url, { waitUntil: 'load', timeout: LOAD_LIMIT_MS });

		await settle(page);

		return response.status();
	} catch (error) {
		throw new CliError(`\`${new URL(url).pathname}\` did not load: ${error.message.split('\n')[0]}`);
	}
}

/**
 * Waits for a page's requests to settle and its scrolling to end, each up to a limit, and for its fonts.
 *
 * @param {import('playwright-core').Page} page The page.
 */
export async function settle(page) {
	await Promise.race([page.waitForLoadState('networkidle'), page.waitForTimeout(QUIET_TIMEOUT_MS)]);
	await page.evaluate(() => document.fonts.ready.then(() => undefined));
	await page.evaluate(
		({ quietMs, limitMs }) =>
			new Promise((done) => {
				let quiet = setTimeout(done, quietMs);

				setTimeout(done, limitMs);
				document.addEventListener(
					'scroll',
					() => {
						clearTimeout(quiet);
						quiet = setTimeout(done, quietMs);
					},
					{ capture: true, passive: true },
				);
			}),
		STILL,
	);
}

/**
 * Follows the steps in order and stops at the first that fails.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Step[]} steps The steps.
 * @param {number} [pauseMs] Pause after each step, which makes a recording easier to follow.
 * @returns {Promise<{ title: string, status: 'passed' | 'failed' | 'skipped', actual?: string }[]>}
 *     What happened at each step.
 */
export async function followSteps(page, steps, pauseMs = 0) {
	const results = [];

	for (const step of steps) {
		if (results.some(({ status }) => status === 'failed')) {
			results.push({ title: describeStep(step), status: 'skipped' });
			continue;
		}

		try {
			await ACTIONS[step.action](page, step);
			await page.waitForTimeout(pauseMs);
			results.push({ title: describeStep(step), status: 'passed' });
		} catch (error) {
			results.push({ title: describeStep(step), status: 'failed', actual: error.message.split('\n')[0] });
		}
	}

	return results;
}

/**
 * A screenshot and what the page did on the way to it.
 *
 * @typedef {object} Capture
 * @property {Buffer} png The screenshot.
 * @property {Awaited<ReturnType<typeof followSteps>>} steps What happened at each step.
 * @property {import('./browser.mjs').PageLog} log Console problems, requests, and blocked hosts.
 * @property {number} emails How many email addresses were covered.
 * @property {(regions: { x: number, y: number, width: number, height: number }[]) => Promise<string[]>} describe
 *     Names the element that each region shows.
 * @property {() => Promise<void>} close Closes the page.
 */

/**
 * Captures one state of a page. The page stays open until `close`, so its elements can be named.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} origin Address of the site, without a path.
 * @param {{ path: string, steps: Step[], colorScheme?: 'light' | 'dark' }} state Page and steps.
 * @param {keyof typeof VIEWPORTS} size `desktop` or `mobile`.
 * @returns {Promise<Capture>} The capture.
 */
export async function captureState(browser, origin, state, size) {
	const { page, log, close } = await openPage(browser, {
		viewport: VIEWPORTS[size],
		mobile: size === 'mobile',
		colorScheme: state.colorScheme,
	});

	try {
		await visit(page, `${origin}${state.path}`);

		const steps = await followSteps(
			page,
			state.steps.filter(({ on }) => !on || on === size),
		);

		await settle(page);

		const countEmails = await coverEmails(page);

		await page.waitForTimeout(PAINT_MS);

		const png = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' });

		const describe = async (regions) =>
			(await page.evaluate(nameElements, regions)).map((name) => redact(name).text);

		return { png, steps, log, emails: countEmails(), close, describe };
	} catch (error) {
		await close();

		throw error;
	}
}

/**
 * Names the element that holds most of each region, for example `button "Send message"`. Runs inside the page, so
 * it uses nothing from this file.
 */
function nameElements(regions) {
	const withText = 'a, button, input, select, textarea, label, h1, h2, h3, h4, h5, h6, img, li, p, svg';

	return regions.map(({ x, y, width, height }) => {
		const area = width * height;
		const holdsMost = (element) => {
			const box = element.getBoundingClientRect();
			const across = Math.min(box.right, x + width) - Math.max(box.left, x);
			const down = Math.min(box.bottom, y + height) - Math.max(box.top, y);

			return across > 0 && down > 0 && across * down >= area / 2;
		};
		const hit = document.elementFromPoint(x + width / 2, y + height / 2);
		let element = hit?.closest(withText) ?? hit;

		while (element?.parentElement && !holdsMost(element)) {
			element = element.parentElement;
		}

		if (!element || element === document.body || element === document.documentElement) {
			return 'page';
		}

		const box = element.getBoundingClientRect();
		// Words from the rest of a container would name something that did not change.
		const isMostOfElement = area >= (box.width * box.height) / 4;
		const words = element.matches(withText)
			? element.textContent
			: isMostOfElement && element.querySelector('h1, h2, h3, h4')?.textContent;
		const text = (
			element.getAttribute('aria-label') ??
			element.getAttribute('alt') ??
			element.getAttribute('placeholder') ??
			(words || '')
		)
			.replace(/\s+/g, ' ')
			.trim();
		// An identifier that a framework makes up means nothing to a reader.
		const isWritten =
			/^[a-z][\w-]*$/i.test(element.id) && !/\d{2}|^(?:radix|headlessui|react-aria|mui)-/.test(element.id);
		const name = element.localName + (isWritten ? `#${element.id}` : '');

		return text ? `${name} "${text.length > 40 ? `${text.slice(0, 39)}…` : text}"` : name;
	});
}
