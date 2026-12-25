// Finds where a scene of a demo first looks or prints different on the base and the head commit.
import { CliError } from '../core/cli-error.mjs';
import { openPage } from './browser.mjs';
import { describeRegions, describeStep, failedStep, followSteps, settle, takeShot, visit } from './capture.mjs';
import { compareCaptures } from './compare-images.mjs';
import { FILMED, showPicture } from './record-scenes.mjs';
import { actsDifferently, readSnapshot } from './step-effects.mjs';

/** The most characters of a line that a difference quotes. */
const MAX_QUOTED = 80;

/** How long a page that differs when it opens gets to finish loading, in milliseconds before each further look at it. */
const LOAD_WAITS_MS = [1000, 2000];

/** The order of the pages that play a scene. The second of each commit shows what changes by itself. */
const PLAYERS = ['base', 'head', 'baseAgain', 'headAgain'];

/** Returns the commit whose scene a player shows. */
const commitOf = (player) => player.replace('Again', '');

const quote = (line) => JSON.stringify(line.length > MAX_QUOTED ? `${line.slice(0, MAX_QUOTED)}…` : line);

/** Returns what a command or a text file shows, without the folder and the address that differ between the commits. */
function linesOf({ recording, text }) {
	const shown = recording
		? `${recording.pieces.map((piece) => piece.text).join('')}\nexit code ${recording.status}`
		: text;

	return shown
		.replace(/~\/(?:base|head)(?![\w-])/g, '~')
		.replace(/\b(localhost|127\.0\.0\.1):\d+/g, '$1')
		.trimEnd()
		.split('\n');
}

/** Returns a line with a sign in place of each number. */
const shape = (line) => line.replace(/\d+(?:[.,:]\d+)*/g, '#');

/** A number with its unit, another word, or what stands between two words. */
const WORDS = /\d+(?:[.,:]\d+)*[a-z]{0,2}(?![\w-])|[\w-]+|[^\w-]+/gi;

/** Whether a line differs from two runs of base only in words that also differ between those, and are as long or alike. */
function variesAlike(line, first, second) {
	const [words, once, twice] = [line, first, second].map((text) => text?.match(WORDS) ?? []);
	const isAlike = (word, other) => word.length === other.length || shape(word) === shape(other);

	return (
		words.length > 0 &&
		words.length === once.length &&
		once.length === twice.length &&
		words.every(
			(word, index) =>
				word === once[index] ||
				(once[index] !== twice[index] && [once[index], twice[index]].some((other) => isAlike(word, other))),
		)
	);
}

/**
 * Finds the first line in which two commits differ. A line that also differs between two runs of base, such as one that
 * ends with the time it took, is compared without its numbers, and without the words that differ, such as a random id.
 *
 * @param {object} base What the base commit shows: a command's recording, or a text.
 * @param {object} head The same of the head commit.
 * @param {() => Promise<object>} again Shows it on the base commit once more. Called only when the two differ.
 * @returns {Promise<string | null>} The difference in words, or `null` when there is none.
 */
export async function compareText(base, head, again) {
	const [before, after] = [base, head].map(linesOf);

	if (before.join('\n') === after.join('\n')) {
		return null;
	}

	const repeated = linesOf(await again());
	const unstable = new Set(
		[
			...before.filter((line) => !repeated.includes(line)),
			...repeated.filter((line) => !before.includes(line)),
		].map(shape),
	);
	const stable = (line) => (unstable.has(shape(line)) ? shape(line) : line);
	const [left, right] = [before, after].map((lines) => lines.map(stable));
	const at = Array.from({ length: Math.max(left.length, right.length) }).findIndex(
		(_, index) => left[index] !== right[index] && !variesAlike(after[index], before[index], repeated[index]),
	);

	if (at === -1) {
		return null;
	}

	const name = (line) => (line === undefined ? 'nothing' : quote(line));

	return `line ${at + 1} is ${name(after[at])}, and was ${name(before[at])}`;
}

/** Shows the start of a scene on a page. Returns why it could not, or `null`. */
async function open(page, scene) {
	if (scene.kind === 'picture') {
		await showPicture(page, scene);

		return null;
	}

	await page.emulateMedia({ colorScheme: scene.colorScheme ?? 'light' });

	try {
		await visit(page, scene.url);
	} catch (error) {
		if (error instanceof CliError) {
			return error.message;
		}

		throw error;
	}

	return null;
}

/** Does one step on a page, and waits until it is still. Returns why it could not, or `null`. */
async function act(page, step) {
	const failed = failedStep(await followSteps(page, [step]));

	if (failed) {
		return failed.actual;
	}

	await settle(page);

	return null;
}

/** Does the same on every page at once. Returns what came of it, by player. */
async function fromEach(pages, work) {
	const outcomes = await Promise.all(
		Object.entries(pages).map(async ([player, page]) => [player, await work(page, player)]),
	);

	return Object.fromEntries(outcomes);
}

/** Returns how to open a page that shows scenes. */
const pageFor = (scenes, viewport) => ({
	viewport,
	serviceWorkers: scenes.some(({ usesServiceWorkers }) => usesServiceWorkers),
});

/** Returns the steps of a scene that store the values its page starts from. */
const storedSteps = ({ steps = [] }) => steps.filter(({ action }) => action === 'store');

/** Returns the steps of a scene that happen once its page is open. */
const playedSteps = ({ steps = [] }) => steps.filter(({ action }) => action !== 'store');

/** Compares what the pages show now, and names what differs most, or returns `null`. */
async function compareNow(canvas, pages) {
	const { regions } = await compareCaptures(canvas, await fromEach(pages, takeShot));

	return regions.length > 0 ? (await describeRegions(pages.head, regions.slice(0, 1)))[0] : null;
}

/** Compares the pages as {@link compareNow} does once they are open, where a difference that loading ends is none. */
async function compareOpened(canvas, pages) {
	let what = await compareNow(canvas, pages);

	for (const wait of LOAD_WAITS_MS) {
		if (what) {
			await pages.head.waitForTimeout(wait);
			what = await compareNow(canvas, pages);
		}
	}

	return what;
}

/**
 * Where a scene first looks different.
 *
 * @typedef {object} Difference
 * @property {string} where The moment and the place, in words.
 * @property {boolean} isRestyled Whether the page differs from the start, and base can do every step with the same
 *     result, so that the steps use nothing that only head has.
 * @property {boolean} isUnproven Whether nothing differed before head failed a step that it did when it was filmed.
 */

/** Reads what each page says now. */
const readPages = (pages) => fromEach(pages, async (page) => readSnapshot(await page.locator('body').ariaSnapshot()));

/** Returns what each page said before and after a step, for the players that did it. */
function pair(before, after) {
	return Object.fromEntries(
		Object.entries(after).map(([player, reading]) => [player, { before: before[player], after: reading }]),
	);
}

/**
 * Plays one scene on every page at once, and returns where it first differs, or `null`. After that it only plays on, since
 * a later scene can depend on what this one leaves behind.
 */
async function playScene(canvas, everyPage, { compared = true, ...scene }) {
	const pages = { ...everyPage };
	const steps = playedSteps(scene.head);
	const moments = [
		['when it opens', (page, player) => open(page, scene[commitOf(player)])],
		...steps.map((step) => [`after \`${describeStep(step)}\``, (page) => act(page, step)]),
	];
	let found = null;
	let differsAtStart = false;
	let isUnproven = false;
	let hasOwnEffect = false;
	let before = null;

	for (const [index, [when, work]] of moments.entries()) {
		const problems = await fromEach(pages, work);
		const failed = Object.keys(problems).filter((player) => problems[player]);

		failed.forEach((player) => delete pages[player]);

		if (before && pages.base && pages.head) {
			const after = await readPages(pages);

			hasOwnEffect ||= actsDifferently(pair(before, after));
			before = after;
		}

		if (!compared || found) {
			continue;
		}

		if (failed.includes('head')) {
			found = `head could not repeat its steps ${when}`;
			isUnproven = true;
		} else if (failed.includes('base')) {
			found = `${when}, which the base commit cannot do`;
		} else {
			const what = await (index === 0 ? compareOpened : compareNow)(canvas, pages);

			found = what && `${when}, at ${what}`;
		}

		if (index === 0) {
			differsAtStart = Boolean(found);
			// The pages are read once they have loaded, so that this does not count as the effect of the first step.
			before = steps.length > 0 && pages.base && pages.head ? await readPages(pages) : null;
		}
	}

	const isRestyled = Boolean(differsAtStart && steps.length > 0 && pages.base && pages.head && !hasOwnEffect);

	return found && { where: found, isRestyled, isUnproven };
}

/**
 * Opens every page and then plays the scenes, as filming them does, for what this leaves behind on the server. A scene
 * ends at the first step that its page cannot do, which the comparison finds later.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {import('./record-scenes.mjs').Scene[]} scenes The scenes, each a page or a picture.
 * @param {{ width: number, height: number }} [size] Size of the page.
 */
export async function playOnce(browser, scenes, size = FILMED) {
	const { page, close } = await openPage(browser, pageFor(scenes, size));

	try {
		for (const scene of scenes) {
			await open(page, scene);
			await followSteps(page, storedSteps(scene));
		}

		for (const scene of scenes) {
			let problem = await open(page, scene);

			for (const step of playedSteps(scene)) {
				problem ??= await act(page, step);
			}
		}
	} finally {
		await close();
	}
}

/**
 * Finds where each page or picture first looks different. The scenes play in order on both commits, twice on each, so
 * that what changes by itself does not count.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {{ base: import('./record-scenes.mjs').Scene, head: import('./record-scenes.mjs').Scene, compared?: boolean }[]} scenes
 *     The scenes. One that is not to be `compared` only plays, for what it leaves behind.
 * @param {{ width: number, height: number }} [size] Size of the page, which has to be the size it is filmed at.
 * @returns {Promise<(Difference | null)[]>} The first difference of each scene, or `null` when there is none.
 */
export async function compareLooks(browser, scenes, size = FILMED) {
	const heads = scenes.map(({ head }) => head);
	const canvas = await browser.newPage();
	const opened = await Promise.all(PLAYERS.map(() => openPage(browser, pageFor(heads, size))));
	const pages = Object.fromEntries(PLAYERS.map((player, index) => [player, opened[index].page]));
	const differences = [];

	try {
		for (const scene of scenes) {
			await fromEach(pages, async (page, player) => {
				const shown = scene[commitOf(player)];
				const stored = storedSteps(shown);

				if (stored.length > 0) {
					await visit(page, shown.url);
					await followSteps(page, stored);
				}
			});
		}

		for (const scene of scenes) {
			differences.push(await playScene(canvas, pages, scene));
		}
	} finally {
		await Promise.all([canvas.close(), ...opened.map(({ close }) => close())]);
	}

	return differences;
}
