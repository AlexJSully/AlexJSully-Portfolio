// Captures every state on both commits, marks what changed, and draws the visual comparison.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { plural } from '../../render/text/html.mjs';
import { renderVisualDiff } from '../../render/visual-diff.mjs';
import { VIEWPORTS, captureState, openingOf, requireSteps } from '../browser/capture.mjs';
import { choosePins, compareCaptures, drawContactSheet, toWebp } from '../browser/compare-images.mjs';
import { requireSameScene, shiftOfView, thingsApart } from '../browser/same-start.mjs';
import { distance, nameThings, setupsOf } from '../browser/scene-setup.mjs';
import { CliError } from '../core/cli-error.mjs';
import { closeAll, openAll } from '../core/open-all.mjs';
import { MAX_HTML_BYTES } from '../core/text/guard.mjs';
import { SIDES } from '../project/workspace.mjs';
import { sizeOf, sizesOf } from '../pull-request/screen.mjs';
import { requireSynthetic } from '../pull-request/synthetic-data.mjs';
import { inScene } from './live.mjs';

/** Image qualities tried in turn until a page fits its limit. */
const QUALITIES = [0.9, 0.75, 0.6, 0.45];

/** What a page may still get after its pictures were chosen: its sources, its glossary, and who checked it, in bytes. */
const ROOM_FOR_TEXT = 100_000;

/** The most bytes of a page with its pictures. */
const MAX_PICTURED_BYTES = MAX_HTML_BYTES - ROOM_FOR_TEXT;

/** Returns a number of bytes in megabytes, for a person to read. */
const inMegabytes = (bytes) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** The farthest that a thing of a picture may be from a change that is named after it, in pixels. */
const BESIDE_PX = 160;

/** Names what a region shows, on both commits where another element took its place. */
function nameChange(before, after) {
	return before === after ? after : `${before} → ${after}`;
}

/** Names a region of a picture after the nearest thing that the scene names, or returns `null` when none is near. */
function nameNearby({ x, y, width, height }, places) {
	const [nearest] = Object.entries(places)
		.filter(([, { reason }]) => !reason)
		.map(([name, place]) => {
			const edge = {
				x: Math.min(Math.max(place.x, x), x + width),
				y: Math.min(Math.max(place.y, y), y + height),
			};

			return { name, away: distance(place, edge) };
		})
		.toSorted((one, other) => one.away - other.away);

	if (!nearest || nearest.away > BESIDE_PX) {
		return null;
	}

	return `${nearest.away === 0 ? 'At' : 'Beside'} ${nearest.name}`;
}

/** Names what each pinned region shows. Inside one large picture, the things of the scene say where it is. */
function nameRegions(pinned, before, after, places) {
	return pinned.map((region, index) =>
		Object.keys(places).length > 0 && /^canvas\b/.test(after[index])
			? (nameNearby(region, places) ?? 'Elsewhere in the picture')
			: nameChange(before[index], after[index]),
	);
}

/**
 * Captures one size of a state twice on both commits, to tell a change from what moves by itself. The second captures
 * are taken first and closed, because an application can need a gigabyte for each page that is open.
 */
async function captureView({ run, browser, commits, urlOf }, state, size) {
	const [baseUrl, headUrl] = await Promise.all(SIDES.map(urlOf));
	const { scene } = run;
	const steps = nameThings(
		state.steps.filter(({ on }) => !on || on === size),
		scene?.things,
	);
	const setups = setupsOf(scene);

	await requireSameScene(
		browser,
		{ base: `${baseUrl}${state.path}`, head: `${headUrl}${state.path}` },
		{ steps, setups },
		{ ...openingOf(size), colorScheme: state.colorScheme },
	);

	const captureBoth = () =>
		openAll(
			SIDES.map(
				(side) => () =>
					captureState(
						browser,
						side === 'base' ? baseUrl : headUrl,
						{ ...state, steps, setup: setups?.[side] },
						size,
					),
			),
		);
	const again = await captureBoth();

	await closeAll(again);

	const [baseAgain, headAgain] = again;
	const captures = await captureBoth();
	const [base, head] = captures;

	try {
		if (head.status >= 500) {
			throw new CliError(`head answered with status ${head.status} on ${size}`);
		}

		requireSteps([...head.steps, ...headAgain.steps], ` on ${size}`);
		await requireSynthetic(commits, [...base.personal, ...head.personal], `the page at \`${state.path}\``);

		const canvas = await browser.newPage();

		try {
			const compare = (shift) =>
				compareCaptures(
					canvas,
					{ base: base.png, head: head.png, baseAgain: baseAgain.png, headAgain: headAgain.png },
					[],
					shift,
				);
			const shift = shiftOfView(base.places, head.places);
			const beyondShift = shift && (await compare(shift));
			// Where nothing else changed, the move of the view is the change.
			const isBeyondShift = beyondShift?.regions.length > 0;
			const { regions, unstable } = isBeyondShift ? beyondShift : await compare();

			const { pinned } = choosePins(regions);
			const [before, after] = await Promise.all([base, head].map(({ describe }) => describe(pinned)));

			return {
				size,
				...VIEWPORTS[size],
				png: { base: base.png, head: head.png },
				regions,
				names: nameRegions(pinned, before, after, head.places),
				apart: thingsApart(base.places, head.places),
				isBeyondShift,
				unstable,
				sides: { base: withoutPage(base), head: withoutPage(head) },
			};
		} finally {
			await canvas.close();
		}
	} finally {
		await closeAll(captures);
	}
}

/** Keeps what the report shows of a capture. */
function withoutPage({ status, log, steps, emails }) {
	return { status, log, steps, emails };
}

/** Captures one state at each size that the pull request is shown at, and saves a picture of it for a person to review. */
async function captureViews(shared, state, number) {
	const live = inScene(shared);
	const views = [];

	for (const size of sizesOf(live.run.screen)) {
		views.push(await captureView(live, state, size));
	}

	const review = join(live.run.dir, 'review', `state-${number}.jpg`);
	const sheet = await drawContactSheet(
		live.browser,
		state.title,
		views.map(({ size, width, png, regions }) => ({ size, width, regions, ...png })),
	);

	writeFileSync(review, sheet);

	return { views, review };
}

/**
 * Encodes the pictures with the best quality that leaves the page within its limit.
 *
 * @throws {CliError} When no quality does, with how large the page is at the lowest one.
 */
async function encodeToFit({ run, browser }, form, states) {
	const canvas = await browser.newPage();
	const encodeState = async ({ views, ...state }, quality) => {
		const encoded = [];

		for (const { png, ...view } of views) {
			encoded.push({
				...view,
				base: await toWebp(canvas, png.base, quality),
				head: await toWebp(canvas, png.head, quality),
			});
		}

		return { ...state, views: encoded };
	};

	let bytes;

	try {
		for (const quality of QUALITIES) {
			const measured = { states: [] };

			for (const state of states) {
				measured.states.push(await encodeState(state, quality));
			}

			bytes = Buffer.byteLength(drawVisualDiff(run, form, measured));

			if (bytes <= MAX_PICTURED_BYTES) {
				return measured;
			}
		}
	} finally {
		await canvas.close();
	}

	const way = states.length === 1 ? 'show a state with less in it' : 'leave out the states that show the least';

	throw new CliError(
		`the page of ${plural(states.length, 'state')} has ${inMegabytes(bytes)} at the lowest quality, and ${inMegabytes(MAX_PICTURED_BYTES)} is the most: ${way}`,
	);
}

/**
 * Captures the states. One that cannot be shown, or in which no pixel changed, is left out with its reason.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ states: { covers: string[], title: string, summary: string, path: string, steps: import('../browser/capture.mjs').Step[] }[] }} form The filled-in form.
 * @returns {Promise<{ measured: { states: { index: number, title: string, views: object[] }[] }, review: string[], summary: string, covers: string[] }>}
 *     The states that are shown, by their place in the form, a picture of each for a person to review, which ones these are,
 *     and the behaviours that they show.
 * @throws {CliError} When no state is left, or the screenshots do not fit on a page.
 */
export async function measureVisualDiff(live, form) {
	const { states } = form;
	const shown = [];
	const review = [];
	const leftOut = [];

	for (const [index, state] of states.entries()) {
		try {
			const captured = await captureViews(live, state, index + 1);

			review.push(captured.review);

			if (captured.views.some(({ regions }) => regions.length > 0)) {
				shown.push({ index, title: state.title, views: captured.views });
			} else {
				leftOut.push(
					`"${state.title}": no pixel changed on ${sizesOf(live.run.screen).join(' or ')}, unless its picture shows that the steps missed the state`,
				);
			}
		} catch (error) {
			if (!(error instanceof CliError)) {
				throw error;
			}

			leftOut.push(`"${state.title}": ${error.message}`);
		}
	}

	if (shown.length === 0) {
		throw Object.assign(new CliError(leftOut.join('; ')), { review });
	}

	const measured = await encodeToFit(live, form, shown).catch((error) => {
		throw Object.assign(error, { review });
	});
	const summary = [
		`shows ${shown.map(({ title }) => `"${title}"`).join(', ')}`,
		...leftOut.map((reason) => `left out ${reason}`),
	].join('; ');

	return { measured, review, summary, covers: [...new Set(shown.flatMap(({ index }) => states[index].covers))] };
}

/**
 * Draws the visual comparison.
 *
 * @param {Record<string, any>} pr What the page needs to know about the pull request, with the scene and the screen.
 * @param {Parameters<typeof measureVisualDiff>[1]} form The filled-in form.
 * @param {Awaited<ReturnType<typeof measureVisualDiff>>['measured']} measured What the record kept.
 * @returns {string} HTML.
 */
export function drawVisualDiff(pr, { states }, measured) {
	const { scene, screen } = pr;
	const shown = measured.states.map(({ index, views }) => ({
		...states[index],
		steps: nameThings(states[index].steps, scene?.things),
		setup: scene,
		views,
	}));

	return renderVisualDiff(pr, shown, sizeOf(screen));
}
