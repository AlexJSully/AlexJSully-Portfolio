// Builds the visual comparison: every state captured on both commits, with what changed marked.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderVisualDiff } from '../../render/visual-diff.mjs';
import { VIEWPORTS, captureState } from '../browser/capture.mjs';
import {
	choosePins,
	countDifferences,
	drawContactSheet,
	findRegions,
	keepRepeated,
	toWebp,
} from '../browser/compare-images.mjs';
import { CliError } from '../core/cli-error.mjs';
import { MAX_HTML_BYTES } from '../core/guard.mjs';
import { SIDES } from '../project/workspace.mjs';

/** Image qualities tried in turn until a page fits its limit. */
const QUALITIES = [0.9, 0.75, 0.6, 0.45];

/** Captures one size of a state twice on both commits, to tell a change from what moves by itself. */
async function captureView({ browser, urlOf }, state, size) {
	const [baseUrl, headUrl] = await Promise.all(SIDES.map(urlOf));
	const captures = await Promise.all(
		[baseUrl, headUrl, baseUrl, headUrl].map((url) => captureState(browser, url, state, size)),
	);
	const [base, head, baseAgain, headAgain] = captures;

	try {
		const failed = [...head.steps, ...headAgain.steps].find(({ status }) => status === 'failed');

		if (failed) {
			throw new CliError(`head could not do \`${failed.title}\` on ${size}: ${failed.actual}`);
		}

		const canvas = await browser.newPage();

		try {
			const [difference, repeated, noise] = await Promise.all([
				countDifferences(canvas, base.png, head.png),
				countDifferences(canvas, base.png, headAgain.png),
				countDifferences(canvas, base.png, baseAgain.png),
			]);
			const regions = findRegions(keepRepeated(difference, repeated), noise.counts);

			return {
				size,
				...VIEWPORTS[size],
				png: { base: base.png, head: head.png },
				regions,
				names: await head.describe(choosePins(regions).pinned),
				unstable: noise.counts.filter((count) => count > 0).length,
				sides: { base: withoutPage(base), head: withoutPage(head) },
			};
		} finally {
			await canvas.close();
		}
	} finally {
		await Promise.all(captures.map(({ close }) => close()));
	}
}

/** Keeps what the report shows of a capture. */
function withoutPage({ log, steps, emails }) {
	return { log, steps, emails };
}

/** Captures one state at every size, and saves a picture of it for a person to review. */
async function captureViews(live, state, number) {
	const views = await Promise.all(Object.keys(VIEWPORTS).map((size) => captureView(live, state, size)));
	const review = join(live.run.dir, 'review', `state-${number}.jpg`);
	const sheet = await drawContactSheet(
		live.browser,
		state.title,
		views.map(({ size, width, png, regions }) => ({ size, width, regions, ...png })),
	);

	writeFileSync(review, sheet);

	return { views, review };
}

/** Renders the states with the best image quality that fits the page's limit. */
async function renderToFit({ run, browser }, states) {
	const canvas = await browser.newPage();
	const encode = async (view, quality) => ({
		...view,
		base: await toWebp(canvas, view.png.base, quality),
		head: await toWebp(canvas, view.png.head, quality),
	});

	try {
		for (const quality of QUALITIES) {
			const encoded = await Promise.all(
				states.map(async (state) => ({
					...state,
					views: await Promise.all(state.views.map((view) => encode(view, quality))),
				})),
			);
			const html = renderVisualDiff(run, encoded);

			if (Buffer.byteLength(html) <= MAX_HTML_BYTES) {
				return html;
			}
		}
	} finally {
		await canvas.close();
	}

	return null;
}

/**
 * Builds the visual comparison. A state that cannot be shown is left out with its reason, and only when none can
 * be shown is there no page.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ states: { title: string, summary: string, path: string, steps: import('../browser/capture.mjs').Step[] }[] }} data The states.
 * @returns {Promise<{ html: string, review: string[], summary: string }>} The page, a picture per state for a
 *     person to review, and which states are on the page.
 */
export async function buildVisualDiff(live, { states }) {
	const shown = [];
	const review = [];
	const leftOut = [];

	for (const [index, state] of states.entries()) {
		try {
			const captured = await captureViews(live, state, index + 1);

			review.push(captured.review);

			if (captured.views.some(({ regions }) => regions.length > 0)) {
				shown.push({ ...state, views: captured.views });
			} else {
				leftOut.push(
					`"${state.title}": no pixel changed on desktop or mobile, unless its picture shows that the steps missed the state`,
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

	const html = await renderToFit(live, shown);

	if (!html) {
		throw Object.assign(new CliError(`the screenshots do not fit in ${MAX_HTML_BYTES} bytes`), { review });
	}

	const summary = [
		`shows ${shown.map(({ title }) => `"${title}"`).join(', ')}`,
		...leftOut.map((reason) => `left out ${reason}`),
	].join('; ');

	return { html, review, summary };
}
