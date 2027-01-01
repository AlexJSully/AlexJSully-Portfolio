// Puts a page into the state that the data's `scene` describes, the same way on both commits, and finds where the things
// that it names are on the screen.
import { CliError } from '../core/cli-error.mjs';

/** The longest that a script of the scene may run, or the scene take to be ready, and until its things stand still. */
const READY_LIMIT_MS = 10_000;
const STILL_LIMIT_MS = 5000;

/** The longest that finding one thing may take. */
const PLACE_LIMIT_MS = 2000;

/** How long to wait before looking again, and how far a thing may move in that time to count as still, in pixels. */
const LOOK_MS = 150;
const STILL_PX = 0.5;

/** What stands between two things that a drag passes. */
const NEXT = /\s*>\s*/;

/**
 * What a page starts from. Every script runs inside the page.
 *
 * @typedef {object} Setup
 * @property {string} about What is put in place, in words.
 * @property {boolean} [synthetic] Whether its data was written for the run, which it is unless this is `false`.
 * @property {string[]} [files] The files of the project that put its data there, when that is `false`.
 * @property {Record<string, string>} [store] Values for its local storage.
 * @property {string} [set] A script that puts the state in place.
 * @property {string} [ready] An expression that is true once nothing moves any more.
 * @property {Record<string, string>} [things] For each name, an expression of where it is in the window now: a point, a
 *     box, or an element.
 * @property {string} [moved] Why the things do not start at the same place on both commits.
 * @property {'base' | 'head'} [side] The commit whose page it is, for an error to name.
 */

/**
 * Adds to each step where the things are that it names, so that a page finds each for itself.
 *
 * @param {import('./capture.mjs').Step[]} [steps] The steps, as the data file has them.
 * @param {Record<string, string>} [things] The things of the scene.
 * @returns {import('./capture.mjs').Step[]} The steps.
 */
export function nameThings(steps = [], things = {}) {
	const isThing = (name) => Object.hasOwn(things, name);

	return steps.map((step) => {
		const passed = step.action === 'drag' ? String(step.value).split(NEXT) : [];

		return {
			...step,
			...(isThing(step.selector) && { at: things[step.selector] }),
			...(passed.length > 0 && passed.every(isThing) && { to: passed.map((name) => things[name]) }),
		};
	});
}

/**
 * Splits what a step stores, written as `key=value`.
 *
 * @param {import('./capture.mjs').Step} step The step.
 * @returns {[string, string]} The key and its value, which can hold more signs of that kind.
 */
export function readStored({ value }) {
	const split = value.indexOf('=');

	return [value.slice(0, split), value.slice(split + 1)];
}

/**
 * Returns what the page of each commit starts from.
 *
 * @param {Setup} [scene] The scene that both share.
 * @returns {Record<'base' | 'head', Setup> | undefined} The scene with its commit, or nothing without one.
 */
export const setupsOf = (scene) => scene && { base: { ...scene, side: 'base' }, head: { ...scene, side: 'head' } };

/**
 * Moves what the steps store into what a page starts from, because storing loads the page again, which would undo a scene
 * and count its files as a part of its use.
 *
 * @param {import('./capture.mjs').Step[]} steps The steps.
 * @param {Setup} [setup] The scene, if there is one.
 * @returns {{ steps: import('./capture.mjs').Step[], setup?: Setup }} The steps that are left, and what the page starts from.
 */
export function storeFirst(steps, setup) {
	const stored = steps.filter(({ action }) => action === 'store');

	return stored.length === 0
		? { steps, setup }
		: {
				steps: steps.filter(({ action }) => action !== 'store'),
				setup: { ...setup, store: { ...setup?.store, ...Object.fromEntries(stored.map(readStored)) } },
			};
}

/** Runs a script inside a page, and stops waiting for one that does not end. */
async function runInTime(page, script, limitMs) {
	let timer;
	const late = new Promise((_, reject) => {
		timer = setTimeout(reject, limitMs, new Error(`it did not end within ${limitMs / 1000} seconds`));
	});

	try {
		return await Promise.race([page.evaluate(script), late]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Requires that a point is in the part of the page that the window shows.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {{ x: number, y: number }} point The point, in pixels of the window.
 * @throws {Error} When it is outside.
 */
export function requireInWindow(page, { x, y }) {
	const { width, height } = page.viewportSize();

	if (x < 0 || y < 0 || x > width || y > height) {
		throw new Error(`it is at ${Math.round(x)}, ${Math.round(y)}, outside the window of ${width} by ${height}`);
	}
}

/**
 * Finds where a thing is now.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {string} code The expression that returns it.
 * @returns {Promise<{ x: number, y: number }>} Its centre, in pixels of the window.
 * @throws {Error} When the page does not have it, or shows it outside its window.
 */
export async function placeOf(page, code) {
	const place = await runInTime(
		page,
		`(async () => {
		const found = await (${code});
		const { x, y, width = 0, height = 0 } = found instanceof Element ? found.getBoundingClientRect() : (found ?? {});
		return { x: x + width / 2, y: y + height / 2 };
	})()`,
		PLACE_LIMIT_MS,
	);

	if (!Number.isFinite(place.x) || !Number.isFinite(place.y)) {
		throw new Error('the page does not have it now, so its expression returned no place');
	}

	requireInWindow(page, place);

	return place;
}

/** Asks the page until `test` holds. Returns whether it did in time. */
async function waitUntil(page, limit, test) {
	const end = Date.now() + limit;

	while (!(await test())) {
		if (Date.now() > end) {
			return false;
		}

		await page.waitForTimeout(LOOK_MS);
	}

	return true;
}

/**
 * Finds where every thing of a scene is now.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Record<string, string>} [things] The things.
 * @returns {Promise<Record<string, { x: number, y: number, reason?: string }>>} The place of each, or the `reason` why it
 *     has none in the window.
 */
export async function placesOf(page, things = {}) {
	const places = {};

	for (const [name, code] of Object.entries(things)) {
		try {
			places[name] = await placeOf(page, code);
		} catch (error) {
			places[name] = { x: NaN, y: NaN, reason: error.message.split('\n')[0] };
		}
	}

	return places;
}

/**
 * Returns how far apart two places are.
 *
 * @param {{ x: number, y: number }} one One place.
 * @param {{ x: number, y: number }} other The other.
 * @returns {number} Pixels.
 */
export const distance = (one, other) => Math.hypot(one.x - other.x, one.y - other.y);

/** Returns a test of whether every thing is where it was at the last look. */
function standStill(page, things) {
	let last = null;

	return async () => {
		const places = await placesOf(page, things);
		const isStill =
			last &&
			Object.entries(places).every(
				([name, place]) => (place.reason && last[name].reason) || distance(place, last[name]) < STILL_PX,
			);

		last = places;

		return Boolean(isStill);
	};
}

/**
 * Puts the scene in place on a page that has loaded with its stored values, and waits until it is ready.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {Setup} setup The scene.
 * @throws {CliError} When the page cannot do it. The error's `isSetup` tells this from a page that does not load, and its
 *     `isUnfair` that nothing may be compared without it.
 */
export async function arrange(page, { set, ready, things = {}, side }) {
	const fail = (reason) => {
		const where = side ? ` on the ${side} commit` : '';

		throw Object.assign(
			new CliError(
				`the scene could not be put in place${where}: ${reason}. Both commits have to start from it, so use only what both have`,
			),
			{ isSetup: true, isUnfair: true },
		);
	};
	const attempt = async (name, work) => {
		try {
			return await work();
		} catch (error) {
			return fail(`\`${name}\` failed with "${error.message.split('\n')[0]}"`);
		}
	};

	if (set) {
		await attempt('set', () => runInTime(page, `(async () => { ${set}\n })()`, READY_LIMIT_MS));
	}

	const isReady = () => waitUntil(page, READY_LIMIT_MS, () => runInTime(page, ready, READY_LIMIT_MS));

	if (ready && !(await attempt('ready', isReady))) {
		fail(`\`ready\` was not true within ${READY_LIMIT_MS / 1000} seconds`);
	}

	if (Object.keys(things).length > 0 && !(await waitUntil(page, STILL_LIMIT_MS, standStill(page, things)))) {
		fail(`its things still moved after ${STILL_LIMIT_MS / 1000} seconds. Hold them still in \`set\``);
	}
}

/**
 * Says in words what both pages start from.
 *
 * @param {Setup} [setup] The scene, if there is one.
 * @returns {string} One sentence, or an empty string without a scene.
 */
export function describeSetup(setup) {
	if (!setup) {
		return '';
	}

	const { about, synthetic, files = [] } = setup;
	const from = synthetic === false ? ` from ${files.map((file) => `\`${file}\``).join(', ')}` : '';

	return `Both commits start from the same ${from ? '' : 'synthetic '}scene${from}, which is put in place before the first step: ${about.replace(/\.$/, '')}.`;
}
