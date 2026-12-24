// Finds where a scene of a demo first looks or prints different on the base and the head commit.
import { CliError } from '../core/cli-error.mjs';
import { openPage } from './browser.mjs';
import { describeRegions, describeStep, failedStep, followSteps, settle, visit } from './capture.mjs';
import { compareCaptures } from './compare-images.mjs';
import { FILMED, showPicture } from './record-scenes.mjs';
import { actsDifferently, readSnapshot } from './step-effects.mjs';

/** The most characters of a line that a difference quotes. */
const MAX_QUOTED = 80;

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

/**
 * Finds the first line in which two commits differ. A line that also differs between two runs of base, such as one that
 * ends with the time it took, is compared without its numbers.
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
	const shape = (line) => line.replace(/\d+(?:[.,:]\d+)*/g, '#');
	const unstable = new Set(
		[
			...before.filter((line) => !repeated.includes(line)),
			...repeated.filter((line) => !before.includes(line)),
		].map(shape),
	);
	const stable = (line) => (unstable.has(shape(line)) ? shape(line) : line);
	const [left, right] = [before, after].map((lines) => lines.map(stable));
	const at = Array.from({ length: Math.max(left.length, right.length) }).findIndex(
		(_, index) => left[index] !== right[index],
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

/** Does the same on every page. Returns the players that could not. */
async function onEach(pages, work) {
	const outcomes = await Promise.all(
		Object.entries(pages).map(async ([player, page]) => ((await work(player, page)) ? [player] : [])),
	);

	return outcomes.flat();
}

/** Compares what the pages show now, and names what differs most, or returns `null`. */
async function compareNow(canvas, pages) {
	const shots = Object.fromEntries(
		await Promise.all(
			Object.entries(pages).map(async ([player, page]) => [
				player,
				await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' }),
			]),
		),
	);
	const { regions } = await compareCaptures(canvas, shots);

	return regions.length > 0 ? (await describeRegions(pages.head, regions.slice(0, 1)))[0] : null;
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
	const steps = (scene.head.steps ?? []).filter(({ action }) => action !== 'store');
	const moments = [
		['when it opens', (player, page) => open(page, scene[commitOf(player)])],
		...steps.map((step) => [`after \`${describeStep(step)}\``, (_, page) => act(page, step)]),
	];
	const read = async () =>
		Object.fromEntries(
			await Promise.all(
				Object.entries(pages).map(async ([player, page]) => [
					player,
					readSnapshot(await page.locator('body').ariaSnapshot()),
				]),
			),
		);
	let found = null;
	let isUnproven = false;
	let hasOwnEffect = false;
	let before = null;

	for (const [when, work] of moments) {
		const failed = await onEach(pages, work);

		failed.forEach((player) => delete pages[player]);

		if (compared && steps.length > 0 && pages.base && pages.head) {
			const after = await read();

			hasOwnEffect ||= Boolean(before) && actsDifferently(pair(before, after));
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
			const what = await compareNow(canvas, pages);

			found = what && `${when}, at ${what}`;
		}
	}

	const isRestyled = Boolean(
		found?.startsWith(moments[0][0]) && steps.length > 0 && pages.base && pages.head && !hasOwnEffect,
	);

	return found && { where: found, isRestyled, isUnproven };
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
	const canvas = await browser.newPage();
	const opened = await Promise.all(PLAYERS.map(() => openPage(browser, { viewport: size })));
	const pages = Object.fromEntries(PLAYERS.map((player, index) => [player, opened[index].page]));
	const differences = [];

	try {
		for (const scene of scenes) {
			await onEach(pages, async (player, page) => {
				const { url, steps = [] } = scene[commitOf(player)];
				const stored = steps.filter(({ action }) => action === 'store');

				if (stored.length > 0) {
					await visit(page, url);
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
