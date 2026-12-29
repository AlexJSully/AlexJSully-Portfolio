// Checks that a comparison compares: that both commits start from the same view, and that each step touches the same
// thing on both.
import { CliError } from '../core/cli-error.mjs';
import { closeAll, openAll } from '../core/open-all.mjs';
import { SIDES } from '../project/workspace.mjs';
import { openPage } from './browser.mjs';
import {
	POINTING_ACTIONS,
	describeStep,
	dragPath,
	failedStep,
	followSteps,
	isDragByShare,
	settle,
	takeShot,
	targetOf,
	visit,
} from './capture.mjs';
import { countDifferences } from './compare-images.mjs';
import { distance, placesOf, storeFirst } from './scene-setup.mjs';

/** How far apart a thing may start on the two commits, in pixels. */
const SAME_PLACE_PX = 8;

/** How far around a touched point the pictures are compared, in pixels, and the share of them that may differ. */
const AROUND_PX = 24;
const SAME_PICTURE = 0.15;

/** The shortest side of an element on which a point says nothing about what is there, as on a map. A slider is smaller. */
const SURFACE_PX = 200;

/** @typedef {{ base: import('playwright-core').Page, head: import('playwright-core').Page }} Pages The page of each commit. */

/** @typedef {{ x: number, y: number, reason?: string }} Place Where a thing is on screen, or why it is not. */

/** Returns an error that says why two pages cannot be compared. No artifact may go on without the comparison. */
const unfair = (message) => Object.assign(new CliError(message), { isUnfair: true });

/** Says how large the window of a page is, since the same scene can hold in one window and not in another. */
function windowOf(page) {
	const { width, height } = page.viewportSize();

	return `in a window of ${width}×${height}`;
}

const round = ({ x, y }) => `${Math.round(x)}, ${Math.round(y)}`;

/** Returns the names of the things that both commits show. */
const seenOnBoth = (base, head) => Object.keys(head).filter((name) => !base[name].reason && !head[name].reason);

/**
 * Returns which things are at another place on the two commits.
 *
 * @param {Record<string, Place>} base Where each thing is on base.
 * @param {Record<string, Place>} head Where each thing is on head.
 * @returns {{ name: string, away: number }[]} The things that both commits show, and how many pixels lie between.
 */
export const thingsApart = (base, head) =>
	seenOnBoth(base, head)
		.map((name) => ({ name, away: Math.round(distance(base[name], head[name])) }))
		.filter(({ away }) => away > SAME_PLACE_PX);

/** How differently things may have moved for the view to have moved as a whole, in pixels. */
const SAME_SHIFT_PX = 2;

/**
 * Returns how far the view as a whole lies apart on the two commits.
 *
 * @param {Record<string, Place>} base Where each thing is on base.
 * @param {Record<string, Place>} head Where each thing is on head.
 * @returns {{ x: number, y: number } | undefined} Whole pixels from base to head, or nothing when the view is at the same
 *     place, its things have moved apart from each other, or both commits show fewer than two of them.
 */
export function shiftOfView(base, head) {
	const [first, ...others] = seenOnBoth(base, head).map((name) => ({
		x: head[name].x - base[name].x,
		y: head[name].y - base[name].y,
	}));
	const isWhole = others.length > 0 && others.every((other) => distance(first, other) <= SAME_SHIFT_PX);

	return isWhole && Math.hypot(first.x, first.y) > SAME_PLACE_PX
		? { x: Math.round(first.x), y: Math.round(first.y) }
		: undefined;
}

/**
 * Requires that every thing of a scene is in the window on both commits, and starts at the same place there.
 *
 * @param {Pages} pages The pages, with the scene in place.
 * @param {import('./scene-setup.mjs').Setup} [setup] The scene.
 * @throws {CliError} When a thing is missing, or starts somewhere else and the scene does not say why it moves.
 */
export async function requireSameThings(pages, { things = {}, moved } = {}) {
	const [base, head] = await Promise.all(SIDES.map((side) => placesOf(pages[side], things)));
	const missing = Object.keys(things).flatMap((name) =>
		Object.entries({ base: base[name], head: head[name] })
			.filter(([, { reason }]) => reason)
			.map(([side, { reason }]) => `"${name}" on the ${side} commit: ${reason}`),
	);

	if (missing.length > 0) {
		throw unfair(
			`the scene lacks something that its steps need, ${windowOf(pages.head)}. ${missing.join('. ')}. Put it in view on both commits in \`set\`, or correct its expression in \`things\``,
		);
	}

	const apart = thingsApart(base, head).map(
		({ name, away }) =>
			`"${name}" is at ${round(base[name])} on base and at ${round(head[name])} on head, ${away} pixels apart`,
	);

	if (apart.length > 0 && !moved) {
		throw unfair(
			`the two commits do not start from the same view, so nobody can compare them ${windowOf(pages.head)}. ${apart.join('. ')}. Put the same view in place in \`set\`. Only when the change itself moves them, say so in \`moved\``,
		);
	}
}

/** Returns whether a step can press a bare point of a picture, as far as its text shows. */
const mayAim = (step) =>
	isDragByShare(step) || (POINTING_ACTIONS.includes(step.action) && /canvas/i.test(step.selector ?? ''));

/**
 * Returns whether what a scene's steps do depends on where things are in a picture.
 *
 * @param {import('./capture.mjs').Step[]} steps The steps, with the places of the things that they name.
 */
export const isAimed = (steps) => steps.some((step) => step.at || step.to || mayAim(step));

/** Returns the bare points of a map or another picture that a step presses on a page, or an empty list. */
async function barePoints(page, step) {
	if (step.at || step.to || !mayAim(step)) {
		return [];
	}

	const target = targetOf(page, step);

	// Without the element, the step fails on its own and says why.
	if ((await target.count()) === 0) {
		return [];
	}

	const isSurface = await target.evaluate((element, least) => {
		const { width, height } = element.getBoundingClientRect();

		return Math.min(width, height) >= least;
	}, SURFACE_PX);

	if (!isSurface) {
		return [];
	}

	return isDragByShare(step) ? dragPath(page, step) : dragPath(page, { ...step, value: '50%' });
}

/** Returns the share of the picture around a point that differs. */
function differenceAt({ columns, rows, width, height, counts }, { x, y }) {
	const [across, down] = [width / columns, height / rows];
	const near = (at, size, count) => [
		Math.max(0, Math.floor((at - AROUND_PX) / size)),
		Math.min(count - 1, Math.floor((at + AROUND_PX) / size)),
	];
	const [left, right] = near(x, across, columns);
	const [top, bottom] = near(y, down, rows);
	let differing = 0;

	for (let row = top; row <= bottom; row += 1) {
		for (let column = left; column <= right; column += 1) {
			differing += counts[row * columns + column];
		}
	}

	return differing / ((right - left + 1) * across * (bottom - top + 1) * down);
}

/**
 * Requires that a step which presses a bare point of a map or another picture finds the same there on both commits.
 *
 * @param {import('playwright-core').Page} canvas A blank page to work in.
 * @param {Pages} pages The pages, just before the step.
 * @param {import('./capture.mjs').Step} step The step.
 * @throws {CliError} When the two pictures around a point differ.
 */
export async function requireSameTouch(canvas, { base, head }, step) {
	const points = await barePoints(head, step);

	if (points.length === 0) {
		return;
	}

	const target = targetOf(base, step);

	// Finding the points has scrolled to the element on head.
	if (await target.isVisible()) {
		await target.scrollIntoViewIfNeeded();
	}

	const difference = await countDifferences(canvas, ...(await Promise.all([base, head].map(takeShot))));
	const other = points.find((point) => differenceAt(difference, point) > SAME_PICTURE);

	if (other) {
		throw unfair(
			`\`${describeStep(step)}\` does not touch the same thing on both commits: what is at ${round(other)} differs between them ${windowOf(head)}. Give \`scene\` the things that the step is about, and name them in the step in place of points`,
		);
	}
}

/**
 * Plays the steps of a page on both commits once, and requires that they start from the same view and touch the same
 * things. The pages are opened only when a step can press a bare point, or the scene names things.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {Record<'base' | 'head', string>} urls Address of the page on each commit.
 * @param {{ steps: import('./capture.mjs').Step[], setups?: Record<'base' | 'head', import('./scene-setup.mjs').Setup> }} scene
 *     The steps, and what each commit's page starts from.
 * @param {{ viewport: { width: number, height: number }, mobile: boolean }} opening How the page is opened.
 * @throws {CliError} When the two do not start from the same view, or a step touches something else.
 */
export async function requireSameScene(browser, urls, { steps, setups = {} }, opening) {
	if (!isAimed(steps) && !setups.head?.things) {
		return;
	}

	const { base, head } = Object.fromEntries(SIDES.map((side) => [side, storeFirst(steps, setups[side])]));
	const opened = await openAll([() => browser.newPage(), ...SIDES.map(() => () => openPage(browser, opening))]);
	const [canvas, ...sides] = opened;
	const pages = Object.fromEntries(SIDES.map((side, index) => [side, sides[index].page]));

	try {
		await Promise.all([visit(pages.base, urls.base, base.setup), visit(pages.head, urls.head, head.setup)]);
		await requireSameThings(pages, head.setup);

		for (const step of head.steps) {
			await requireSameTouch(canvas, pages, step);

			const results = await Promise.all(SIDES.map((side) => followSteps(pages[side], [step])));

			// Whoever plays the steps for the artifact reports the one that fails.
			if (results.some(failedStep)) {
				return;
			}

			await Promise.all(Object.values(pages).map(settle));
		}
	} finally {
		await closeAll(opened);
	}
}
