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

/** What the browser says when the page it was asked about has been replaced, and how often a page may do that. */
const REPLACED = /context was destroyed|because of a navigation|Cannot find context/i;
const MOST_REPLACED = 5;

/** How long the page may take to finish painting after the last step. */
const PAINT_MS = 250;

/**
 * One step towards a state.
 *
 * @typedef {object} Step
 * @property {string} action One of the names in {@link ACTIONS}.
 * @property {string} [selector] Selector of the element, as {@link locate} reads it, for example `role=button[name="Send"]`.
 * @property {string} [value] Text to type, key to press, points to drag over, milliseconds to wait, or `key=value` to store.
 * @property {keyof typeof VIEWPORTS} [on] The only size that needs the step; every size does without it.
 */

/** What stands in a selector between a frame and what is inside it. */
const INTO_FRAME = ' >> frame >> ';

/**
 * Finds what a step names, also inside frames, as in `iframe.panel >> frame >> role=button`.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {string} selector A Playwright selector, after those of the frames around it, if any.
 * @returns {import('playwright-core').Locator} Everything that matches, in the first frame that each selector matches.
 */
export function locate(page, selector) {
	const parts = selector.split(INTO_FRAME);
	const frame = parts.slice(0, -1).reduce((around, part) => around.frameLocator(part).first(), page);

	return frame.locator(parts.at(-1));
}

/**
 * Returns the element that a step uses, which is the first that its selector matches.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Pick<Step, 'selector'>} step The step.
 * @returns {import('playwright-core').Locator} The element.
 */
export function targetOf(page, { selector }) {
	return locate(page, selector).first();
}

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

/** Points of a drag inside its element, such as `20% > 80%` or `10%,50% > 90%,20%`. */
const DRAG_POINTS = /^\s*\d{1,3}%(?:\s*,\s*\d{1,3}%)?(?:\s*>\s*\d{1,3}%(?:\s*,\s*\d{1,3}%)?)*\s*$/;

/** How many moves a drag makes between two points, so that a page sees it travel. */
const DRAG_MOVES = 8;

/**
 * Finds where a drag starts and what it passes. With one point, it starts at the thumb of a slider or at the centre of
 * any other element.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Step} step The step. Its value holds the points, or the selector of the element to drop on.
 * @returns {Promise<{ x: number, y: number }[]>} At least two points of the page's visible part.
 */
export async function dragPath(page, { selector, value }) {
	const target = targetOf(page, { selector });

	await target.scrollIntoViewIfNeeded();

	const boxOf = async (locator) => {
		const box = await locator.boundingBox();

		if (!box) {
			throw new Error('the element to drag, or to drop on, is not visible');
		}

		return box;
	};
	const at = ({ x, y, width, height }, across, down = 50) => ({
		x: x + (width * across) / 100,
		y: y + (height * down) / 100,
	});
	const box = await boxOf(target);
	const start = async () => {
		const share = await target.evaluate((element) =>
			element.matches('input[type=range]')
				? (100 * (element.valueAsNumber - (element.min || 0))) / ((element.max || 100) - (element.min || 0))
				: 50,
		);

		return at(box, share);
	};

	if (!DRAG_POINTS.test(value)) {
		return [await start(), at(await boxOf(locate(page, value).first()), 50)];
	}

	const points = value.split('>').map((point) => at(box, ...point.split(',').map(Number.parseFloat)));

	return points.length > 1 ? points : [await start(), ...points];
}

/** Presses the mouse at the first point, moves it over the others, and lets go. */
async function drag(page, step) {
	const [first, ...others] = await dragPath(page, step);

	await page.mouse.move(first.x, first.y);
	await page.mouse.down();

	for (const { x, y } of others) {
		await page.mouse.move(x, y, { steps: DRAG_MOVES });
	}

	await page.mouse.up();
}

/** What each action does. */
const ACTIONS = {
	click: (page, step) => targetOf(page, step).click(),
	hover: (page, step) => targetOf(page, step).hover(),
	doubleClick: (page, step) => targetOf(page, step).dblclick(),
	rightClick: (page, step) => targetOf(page, step).click({ button: 'right' }),
	focus: (page, step) => targetOf(page, step).focus(),
	scrollTo: (page, step) => targetOf(page, step).scrollIntoViewIfNeeded(),
	fill: (page, step) => targetOf(page, step).fill(step.value),
	type: (page, { value }) => page.keyboard.type(value),
	select: (page, step) => targetOf(page, step).selectOption(step.value),
	waitFor: (page, step) => targetOf(page, step).waitFor(),
	press: (page, step) => (step.selector ? targetOf(page, step).press(step.value) : page.keyboard.press(step.value)),
	drag,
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
		const options = { waitUntil: 'load', timeout: LOAD_LIMIT_MS };
		// The browser stays on a page, and returns no answer, when only the part after the hash differs.
		const response = (await page.goto(url, options)) ?? (await page.reload(options));

		await settle(page);

		return response.status();
	} catch (error) {
		throw new CliError(`\`${new URL(url).pathname}\` did not load: ${error.message.split('\n')[0]}`);
	}
}

/**
 * Waits for a page's requests to settle and its scrolling to end, each up to a limit, and for its fonts. Starts again
 * when the page goes on to another one.
 *
 * @param {import('playwright-core').Page} page The page.
 * @throws {CliError} When it never stays on one page.
 */
export async function settle(page) {
	for (let replaced = 0; replaced < MOST_REPLACED; replaced += 1) {
		try {
			await waitUntilStill(page);

			return;
		} catch (error) {
			if (!REPLACED.test(error.message)) {
				throw error;
			}

			await page.waitForLoadState('load');
		}
	}

	throw new CliError('it kept loading another page');
}

/** Waits once for what {@link settle} waits for. */
async function waitUntilStill(page) {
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

/** Says why an element could not be used in time, or returns an empty string when the page shows it. */
async function explainTimeout(page, { selector }) {
	const found = locate(page, selector);
	const count = await found.count();

	if (count === 0) {
		return ' No element of the page matches it at this point.';
	}

	if (await found.first().isVisible()) {
		return '';
	}

	const shown = await found.filter({ visible: true }).count();

	return shown > 0
		? ` The first of ${count} elements that match it is hidden. Add \` >> visible=true\` to use one that is shown.`
		: ` ${count === 1 ? 'The element that matches it is' : `All ${count} elements that match it are`} hidden at this point.`;
}

/**
 * Follows the steps in order and stops at the first that fails.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Step[]} steps The steps.
 * @param {Partial<typeof ACTIONS>} [visible] Actions that a recording does in another way, so that a viewer sees them.
 * @returns {Promise<{ title: string, status: 'passed' | 'failed' | 'skipped', actual?: string }[]>}
 *     What happened at each step.
 */
export async function followSteps(page, steps, visible = {}) {
	const actions = { ...ACTIONS, ...visible };
	const results = [];

	for (const step of steps) {
		if (results.some(({ status }) => status === 'failed')) {
			results.push({ title: describeStep(step), status: 'skipped' });
			continue;
		}

		try {
			await actions[step.action](page, step);
			results.push({ title: describeStep(step), status: 'passed' });
		} catch (error) {
			const reason = error.message.split('\n')[0];
			const more = error.name === 'TimeoutError' && step.selector ? await explainTimeout(page, step) : '';

			results.push({ title: describeStep(step), status: 'failed', actual: reason + more });
		}
	}

	return results;
}

/**
 * Returns the step that failed, if any.
 *
 * @param {Awaited<ReturnType<typeof followSteps>>} results What happened at each step.
 * @returns {{ title: string, actual?: string } | undefined} The step.
 */
export function failedStep(results) {
	return results.find(({ status }) => status === 'failed');
}

/**
 * Requires that head could do every step.
 *
 * @param {Awaited<ReturnType<typeof followSteps>>} results What happened at each step.
 * @param {string} [where] The size of the page, where that matters.
 * @throws {CliError} When a step failed, which the error's `step` describes.
 */
export function requireSteps(results, where = '') {
	const failed = failedStep(results);

	if (failed) {
		throw Object.assign(new CliError(`head could not do \`${failed.title}\`${where}: ${failed.actual}`), {
			step: failed.title,
		});
	}
}

/**
 * Takes the screenshot of a page that a comparison uses, without what moves by itself.
 *
 * @param {import('playwright-core').Page} page The page.
 * @returns {Promise<Buffer>} A PNG with one pixel for each CSS pixel.
 */
export function takeShot(page) {
	return page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' });
}

/**
 * A screenshot and what the page did on the way to it.
 *
 * @typedef {object} Capture
 * @property {number} status Status of the page's answer.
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
		const status = await visit(page, `${origin}${state.path}`);

		const steps = await followSteps(
			page,
			state.steps.filter(({ on }) => !on || on === size),
		);

		await settle(page);

		const countEmails = await coverEmails(page);

		await page.waitForTimeout(PAINT_MS);

		const png = await takeShot(page);

		return {
			status,
			png,
			steps,
			log,
			emails: countEmails(),
			close,
			describe: (regions) => describeRegions(page, regions),
		};
	} catch (error) {
		await close();

		throw error;
	}
}

/**
 * Names the element that each region of a page shows.
 *
 * @param {import('playwright-core').Page} page The page, as it was captured.
 * @param {{ x: number, y: number, width: number, height: number }[]} regions The regions.
 * @returns {Promise<string[]>} The names, without private values.
 */
export async function describeRegions(page, regions) {
	return (await page.evaluate(nameElements, regions)).map((name) => redact(name).text);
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
