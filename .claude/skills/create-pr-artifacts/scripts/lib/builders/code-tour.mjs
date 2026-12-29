// Reads the lines that a code tour stops at, and draws the tour.
import { renderCodeTour } from '../../render/code-tour.mjs';
import { NOT_REVIEWED, kindOf } from '../pull-request/applicability.mjs';
import { changedLines, excerptOf } from '../pull-request/excerpts.mjs';

/**
 * Reads the lines of each stop.
 *
 * @param {Record<string, any>} run The run, with the changed files.
 * @param {{ stops: { file: string, side?: string, lines: [number, number] }[] }} form The filled-in form.
 * @param {(side: string, path: string) => Promise<string | null>} getFile Reads a file of a commit.
 * @returns {Promise<{ measured: { stops: { side: string, excerpt: ReturnType<typeof excerptOf> }[] } }>} What a record keeps.
 */
export async function measureCodeTour(run, { stops }, getFile) {
	const changedIn = new Map(run.files.map(({ path, patch }) => [path, changedLines(patch)]));
	const read = await Promise.all(
		stops.map(async ({ file, side = 'head', lines }) => {
			const changed = changedIn.get(file)?.[side] ?? new Set();

			return { side, excerpt: excerptOf(await getFile(side, file), lines, changed) };
		}),
	);

	return { measured: { stops: read } };
}

/**
 * Draws the tour.
 *
 * @param {Record<string, any>} pr What the page needs to know about the pull request.
 * @param {Record<string, any>} form The filled-in form.
 * @param {Awaited<ReturnType<typeof measureCodeTour>>['measured']} measured What the record kept.
 * @returns {string} HTML.
 */
export function drawCodeTour(pr, form, measured) {
	const { verify = [], flow = null } = form;
	const stops = form.stops.map((stop, index) => ({ ...stop, ...measured.stops[index] }));
	const reviewable = pr.files.filter(({ path }) => !NOT_REVIEWED.includes(kindOf(path)));

	return renderCodeTour(pr, { ...form, verify, flow, stops }, reviewable);
}
