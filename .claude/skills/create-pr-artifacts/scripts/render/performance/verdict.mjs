// Counts in one sentence what a performance comparison found, above the cards that name each figure.
import { median } from '../../lib/measure/series.mjs';
import { plural } from '../page.mjs';
import { SMALLEST_SHARE, isClear, isUnchanged, shareOf, toneOfRuns } from './figures.mjs';
import { total } from './sizes.mjs';

/** What is said about each number of figures, in the order in which it is said. */
const SAID = {
	better: 'better',
	worse: 'worse',
	neither: 'neither better nor worse',
	same: 'the same',
	unclear: 'with no clear difference',
};

/** Returns what the runs of one figure support. */
function findingOf(series) {
	if (isUnchanged(series)) {
		return 'same';
	}

	if (!isClear(series)) {
		return 'unclear';
	}

	if (shareOf(median(series.base), median(series.head)) < SMALLEST_SHARE) {
		return 'same';
	}

	if (series.better === 'neither') {
		return 'neither';
	}

	return toneOfRuns(series) === 'better' ? 'better' : 'worse';
}

/** Returns the compressed total of a set of files as one run of each commit, or nothing when it was not measured. */
const sizeOf = (pair) =>
	pair ? [{ base: [total(pair.base.groups, 'gzip')], head: [total(pair.head.groups, 'gzip')] }] : [];

/**
 * Says how many figures got better or worse, and how many show nothing.
 *
 * @param {import('./performance.mjs').Measurement} measurement What was measured.
 * @returns {string} For example `11 figures: 2 better, 1 worse, 8 with no clear difference.`.
 */
export function describeVerdict({ built, pageLoad, pageRuns, timings }) {
	const figures = [
		...[...timings, ...pageRuns].filter(({ around }) => !around),
		...sizeOf(built),
		...sizeOf(pageLoad),
	].map(findingOf);
	const counts = Object.entries(SAID)
		.map(([finding, words]) => [figures.filter((other) => other === finding).length, words])
		.filter(([count]) => count > 0)
		.map(([count, words]) => `${count} ${words}`);

	return `${plural(figures.length, 'figure')}: ${counts.join(', ')}.`;
}
