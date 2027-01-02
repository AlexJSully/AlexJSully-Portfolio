// Opens a page, follows the steps that lead to one state of it, and takes a screenshot.
import { CliError } from '../core/cli-error.mjs';
import { redact } from '../core/text/guard.mjs';
import { openPage, untilQuiet, usesTouch } from './browser.mjs';
import { coverEmails } from './cover-emails.mjs';
import { pointerOf } from './pointer.mjs';
import { arrange, placeOf, placesOf, readStored, requireInWindow, storeFirst } from './scene-setup.mjs';

/** The two sizes every visual state is captured at, which match GitHub's own example. */
export const VIEWPORTS = {
	desktop: { width: 1280, height: 800 },
	mobile: { width: 390, height: 844 },
};

/**
 * Returns how a page is opened at one of the two sizes. The smaller one acts as a phone.
 *
 * @param {keyof typeof VIEWPORTS} size `desktop` or `mobile`.
 * @returns {{ viewport: { width: number, height: number }, mobile: boolean }} Options for `openPage`.
 */
export const openingOf = (size) => ({ viewport: VIEWPORTS[size], mobile: size === 'mobile' });

/**
 * Names the size of a page for a reader.
 *
 * @param {{ width: number, height: number }} viewport Its size.
 * @returns {string} For example `1280 by 800`.
 */
export const nameSize = ({ width, height }) => `${width} by ${height}${height > width ? ', as on a phone' : ''}`;

/** The longest one step may wait for its element, on a page that has already settled. */
const STEP_TIMEOUT_MS = 5000;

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
 * @property {string} [selector] Selector of the element, as {@link locate} reads it, for example `role=button[name="Send"]`,
 *     or the name of a thing of the scene.
 * @property {string} [value] Text to type, key to press, points or things to drag over, milliseconds to wait or to hold,
 *     or `key=value` to store.
 * @property {string} [at] Where the thing that `selector` names is, as an expression that the page evaluates.
 * @property {string[]} [to] Where the things are that a drag passes.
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

/** Puts values in the local storage of the site that a page shows. */
const writeValues = (page, values) =>
	page.evaluate((entries) => entries.forEach(([key, text]) => localStorage.setItem(key, text)), values);

/**
 * Puts values in a site's local storage through an empty page beside this one, so that this one loads once and already
 * starts with them.
 */
async function storeBefore(page, origin, values) {
	const beside = await page.context().newPage();

	try {
		await beside.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
		await beside.goto(origin);
		await writeValues(beside, values);
	} finally {
		await beside.close();
	}
}

/** Puts values in the page's local storage and loads the page again, so that its scripts start with them. */
async function storeValues(page, values) {
	await writeValues(page, values);
	await page.reload({ waitUntil: 'load' });
	await settle(page);
}

/** Stores the one value of a step. */
const store = (page, step) => storeValues(page, [readStored(step)]);

/** Points of a drag inside its element, such as `20% > 80%` or `10%,50% > 90%,20%`. */
const DRAG_POINTS =
	/^\s*\d{1,3}(?:\.\d+)?%(?:\s*,\s*\d{1,3}(?:\.\d+)?%)?(?:\s*>\s*\d{1,3}(?:\.\d+)?%(?:\s*,\s*\d{1,3}(?:\.\d+)?%)?)*\s*$/;

/**
 * Requires that a press at a point reaches an element. Whatever holds the element counts too, because a press on it is what
 * the element would pass on.
 *
 * @throws {Error} When the point is outside the window, or something else covers it.
 */
async function requireReached(page, target, point) {
	requireInWindow(page, point);

	const box = await target.boundingBox();
	const cover = await target.evaluate(
		(element, { x, y }) => {
			const { left, top } = element.getBoundingClientRect();
			const hit = element.getRootNode().elementFromPoint(left + x, top + y);
			const isReached =
				!hit || element.contains(hit) || hit.contains(element) || hit.closest('label')?.control === element;

			return isReached ? null : `${hit.localName}${hit.id && `#${hit.id}`}`;
		},
		{ x: point.x - box.x, y: point.y - box.y },
	);

	if (cover) {
		throw new Error(`a press would not reach the element, because something else covers it: ${cover}`);
	}
}

/** How many moves a drag makes between two points, so that a page sees it travel. */
const DRAG_MOVES = 8;

/**
 * Returns whether a drag names its points by their share of the element, and not by what is there.
 *
 * @param {Step} step The step.
 */
export const isDragByShare = ({ action, value, at, to }) => action === 'drag' && !at && !to && DRAG_POINTS.test(value);

/**
 * Finds where a drag starts and what it passes. With one point, it starts at the thumb of a slider or at the centre of
 * any other element.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Step} step The step. Its value holds the points, the selector of the element to drop on, or names of things.
 * @returns {Promise<{ x: number, y: number }[]>} At least two points of the page's visible part.
 * @throws {Error} When a press at the first would miss the element, or the element to drop on is outside the window, or one of them is not visible.
 */
export async function dragPath(page, { selector, value, at: from, to }) {
	if (from) {
		return Promise.all([from, ...to].map((code) => placeOf(page, code)));
	}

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
	/** Returns the first point, which is inside the element also when it is named by its far edge. */
	const startAt = async ({ x, y }) => {
		const point = { x: Math.min(x, box.x + box.width - 1), y: Math.min(y, box.y + box.height - 1) };

		await requireReached(page, target, point);

		return point;
	};
	const start = async () => {
		const share = await target.evaluate((element) =>
			element.matches('input[type=range]')
				? (100 * (element.valueAsNumber - (element.min || 0))) / ((element.max || 100) - (element.min || 0))
				: 50,
		);

		return startAt(at(box, share));
	};

	if (to) {
		return [await start(), ...(await Promise.all(to.map((code) => placeOf(page, code))))];
	}

	if (!DRAG_POINTS.test(value)) {
		const end = at(await boxOf(locate(page, value).first()), 50);

		requireInWindow(page, end);

		return [await start(), end];
	}

	const [first, ...others] = value.split('>').map((point) => at(box, ...point.split(',').map(Number.parseFloat)));

	return others.length > 0 ? [await startAt(first), ...others] : [await start(), first];
}

/** Presses at the first point, moves over the others, and lets go. */
async function drag(page, step) {
	const [first, ...others] = await dragPath(page, step);
	const pointer = pointerOf(page);
	let from = first;

	await pointer.down(first);

	for (const to of others) {
		for (let move = 1; move <= DRAG_MOVES; move += 1) {
			const part = move / DRAG_MOVES;

			await pointer.move({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
		}

		from = to;
	}

	await pointer.up();
}

/**
 * Finds the point that a step presses: the thing that it names, or the centre of its element.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Step} step The step.
 * @returns {Promise<{ x: number, y: number }>} The point.
 * @throws {Error} When the element is not visible, or a press there would miss it.
 */
export async function pointOf(page, step) {
	if (step.at) {
		return placeOf(page, step.at);
	}

	const target = targetOf(page, step);

	await target.scrollIntoViewIfNeeded();

	const box = await target.boundingBox();

	if (!box) {
		throw new Error('the element is not visible');
	}

	const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

	await requireReached(page, target, point);

	return point;
}

/** Presses at a point for as long as the step's value says, in milliseconds. */
async function hold(page, step) {
	const pointer = pointerOf(page);

	await pointer.down(await pointOf(page, step));
	await page.waitForTimeout(Number(step.value));
	await pointer.up();
}

/**
 * Clicks what a step names, or taps it on a phone.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Step} step The step.
 * @param {{ clicks?: number, button?: 'left' | 'right' }} [options] How often, and with which button of the mouse.
 */
export async function clickOn(page, step, { clicks = 1, button = 'left' } = {}) {
	const isTapped = usesTouch(page) && button === 'left';
	const target = step.at ? null : targetOf(page, step);

	if (!isTapped) {
		const options = { button, clickCount: clicks };

		if (target) {
			await target.click(options);
		} else {
			const { x, y } = await placeOf(page, step.at);

			await page.mouse.click(x, y, options);
		}

		return;
	}

	for (let tap = 0; tap < clicks; tap += 1) {
		if (target) {
			await target.tap();
		} else {
			const { x, y } = await placeOf(page, step.at);

			await page.touchscreen.tap(x, y);
		}
	}
}

/** Moves the mouse over what a step names. */
async function hover(page, step) {
	if (step.at) {
		const { x, y } = await placeOf(page, step.at);

		await page.mouse.move(x, y);
	} else {
		await targetOf(page, step).hover();
	}
}

/** What each action does. */
const ACTIONS = {
	click: (page, step) => clickOn(page, step),
	hover,
	doubleClick: (page, step) => clickOn(page, step, { clicks: 2 }),
	rightClick: (page, step) => clickOn(page, step, { button: 'right' }),
	hold,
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

/** Actions that press or point at a place, so that they can take a thing of the scene or a point of a canvas. */
export const POINTING_ACTIONS = ['click', 'doubleClick', 'rightClick', 'hover', 'hold', 'drag'];

/** Describes a step for a person, for example `click role=button[name="Send"]`. */
export function describeStep({ action, selector, value, on }) {
	if (action === 'store') {
		return `store a value for ${JSON.stringify(value.split('=')[0])} and load the page again`;
	}

	const only = { mobile: '(phone only)', desktop: '(desktop only)' }[on];

	return [action, selector, value === undefined ? '' : JSON.stringify(value), only].filter(Boolean).join(' ');
}

/** Returns whether a step puts a value into what a page has saved. */
export const isStored = ({ action }) => action === 'store';

/** Returns whether a step types a text, which whoever wrote the step chose. */
export const isTyped = ({ action }) => action === 'fill' || action === 'type';

/**
 * Says that a page started from values the data file put in its local storage, so that no reader takes them for real.
 *
 * @param {Step[]} steps The steps.
 * @returns {string} The sentences, with each key in backticks, or an empty string when no step stores a value.
 */
export function describeStored(steps) {
	const keys = steps.filter(isStored).map(({ value }) => `\`${value.split('=')[0]}\``);

	return keys.length > 0
		? `The page starts from synthetic saved data (${keys.join(', ')}), so names and numbers from it are not real. The page that shows them is.`
		: '';
}

/**
 * Says that the text which the steps type in is synthetic.
 *
 * @param {Step[]} steps The steps.
 * @returns {string} The sentence, or an empty string when no step types anything.
 */
export function describeTyped(steps) {
	return steps.some(isTyped) ? 'The text that is typed in is synthetic.' : '';
}

/**
 * Opens an address and waits for it to load, for its fonts, and for its requests to settle.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {string} url Address on localhost.
 * @param {import('./scene-setup.mjs').Setup} [setup] The scene to put in place once it has loaded. Its stored values are
 *     there before it loads.
 * @returns {Promise<number>} Status of the answer.
 * @throws {CliError} When it does not load, or cannot be put into the scene.
 */
export async function visit(page, url, setup) {
	page.setDefaultTimeout(STEP_TIMEOUT_MS);

	const { store: stored = {}, ...scene } = setup ?? {};
	const values = Object.entries(stored);

	try {
		if (values.length > 0) {
			await storeBefore(page, new URL(url).origin, values);
		}

		const options = { waitUntil: 'load', timeout: LOAD_LIMIT_MS };
		// The browser stays on a page, and returns no answer, when only the part after the hash differs.
		const response = (await page.goto(url, options)) ?? (await page.reload(options));

		await settle(page);

		if (setup) {
			await putInPlace(page, scene);
		}

		return response.status();
	} catch (error) {
		if (error.isSetup) {
			throw error;
		}

		throw new CliError(`\`${new URL(url).pathname}\` did not load: ${error.message.split('\n')[0]}`);
	}
}

/**
 * Puts a loaded page into a scene. Values that its scripts start from make it load again.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {import('./scene-setup.mjs').Setup} setup The scene.
 * @throws {CliError} When the page cannot be put into it.
 */
export async function putInPlace(page, setup) {
	const values = Object.entries(setup.store ?? {});

	if (values.length > 0) {
		await storeValues(page, values);
	}

	await arrange(page, setup);

	if (setup.set || setup.ready) {
		await settle(page);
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
	await Promise.race([
		Promise.all([page.waitForLoadState('networkidle'), untilQuiet(page, QUIET_TIMEOUT_MS)]),
		page.waitForTimeout(QUIET_TIMEOUT_MS),
	]);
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
 * Says why an element could not be used in time, or returns an empty string when neither the page nor what the browser
 * library `tried` tells.
 */
async function explainTimeout(page, { selector }, tried) {
	const found = locate(page, selector);
	const count = await found.count();

	if (count === 0) {
		return ' No element of the page matches it at this point.';
	}

	if (await found.first().isVisible()) {
		const [, cover] = /(<.+) intercepts pointer events/.exec(tried) ?? [];

		if (cover) {
			return ` Something else covers the element: ${redact(cover).text}.`;
		}

		return /element is not enabled/.test(tried) ? ' The element is disabled.' : '';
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
			const more =
				error.name === 'TimeoutError' && step.selector && !step.at
					? await explainTimeout(page, step, error.message)
					: '';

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
 * @property {import('playwright-core').Page} page The page.
 * @property {number} status Status of the page's answer.
 * @property {Buffer} png The screenshot.
 * @property {Awaited<ReturnType<typeof followSteps>>} steps What happened at each step.
 * @property {import('./browser.mjs').PageLog} log Console problems, requests, and blocked hosts.
 * @property {number} emails How many email addresses were covered.
 * @property {import('../core/text/private-data.mjs').Personal[]} personal What else it shows that can be about a real person.
 * @property {Awaited<ReturnType<typeof placesOf>>} places Where the things of the scene are in the screenshot.
 * @property {(regions: { x: number, y: number, width: number, height: number }[]) => Promise<string[]>} describe
 *     Names the element that each region shows.
 * @property {() => Promise<void>} close Closes the page.
 */

/**
 * Captures one state of a page. The page stays open until `close`, so its elements can be named.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} origin Address of the site, without a path.
 * @param {{ path: string, steps: Step[], colorScheme?: 'light' | 'dark', setup?: import('./scene-setup.mjs').Setup, onOpen?: (page: import('playwright-core').Page) => Promise<void> }} state
 *     Page, steps, the scene that they start from, and what to do with the page before it loads.
 * @param {keyof typeof VIEWPORTS} size `desktop` or `mobile`.
 * @returns {Promise<Capture>} The capture.
 */
export async function captureState(browser, origin, state, size) {
	const { page, log, close } = await openPage(browser, {
		...openingOf(size),
		colorScheme: state.colorScheme,
	});

	try {
		await state.onOpen?.(page);

		const { steps: played, setup } = storeFirst(
			state.steps.filter(({ on }) => !on || on === size),
			state.setup,
		);
		const status = await visit(page, `${origin}${state.path}`, setup);
		const steps = await followSteps(page, played);

		// The page has settled after its visit, so only a step can have started something.
		if (played.length > 0) {
			await settle(page);
		}

		const cover = await coverEmails(page);

		await page.waitForTimeout(PAINT_MS);

		const png = await takeShot(page);
		const places = await placesOf(page, setup?.things);

		return {
			page,
			status,
			png,
			steps,
			log,
			emails: cover.emails(),
			personal: cover.personal(),
			places,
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
	const labelled = '[aria-label], dialog, nav, header, footer, aside, form';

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

		// A reader knows a part of the page by its label, not by the box inside it that a style needs.
		const part = element.matches(withText) ? null : element.closest(labelled);
		const around = part?.getBoundingClientRect();

		if (around && around.width * around.height <= area * 2) {
			element = part;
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
