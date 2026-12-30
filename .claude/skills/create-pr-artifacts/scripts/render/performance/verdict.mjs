// Says what a performance comparison found, in the heading of its page and in the sentence under it.
import { plural } from '../text/html.mjs';
import {
	SMALLEST_SHARE,
	isClear,
	isUnchanged,
	limitsOf,
	sayName,
	sayRunsShare,
	sayShare,
	shareOf,
	toneOfRuns,
} from './figures.mjs';
import { total } from './sizes.mjs';

/** What is said about each number of figures, in the order in which it is said. */
const SAID = {
	better: 'better',
	worse: 'worse',
	neither: 'neither better nor worse',
	tiny: 'changed by under 0.1%',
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

	if (shareOf(...limitsOf(series).farthest) < SMALLEST_SHARE) {
		return 'tiny';
	}

	if (series.better === 'neither') {
		return 'neither';
	}

	return toneOfRuns(series) === 'better' ? 'better' : 'worse';
}

/** Returns the compressed total of a set of files as one run of each commit, or nothing when it was not measured. */
function sizeOf(pair, name) {
	if (!pair) {
		return [];
	}

	const [before, after] = [pair.base, pair.head].map(({ groups }) => total(groups, 'gzip'));

	return [
		{
			base: [before],
			head: [after],
			said: () => `${name}, compressed: ${sayShare(before, after, ['smaller', 'larger'])}`,
		},
	];
}

/** Returns every figure that is counted: all but those of the whole program around a measured part. */
const countedIn = ({ built, pageLoad, pageRuns, timings }) => [
	...[...timings, ...pageRuns]
		.filter(({ around }) => !around)
		.map((series) => ({ ...series, said: () => `${series.group}: ${sayName(series)} ${sayRunsShare(series)}` })),
	...sizeOf(built, 'Built files'),
	...sizeOf(pageLoad, 'First load'),
];

/**
 * Names the result: the figure that is better or worse when it is the only one, and otherwise how many there are of each.
 *
 * @param {import('./performance.mjs').Measurement} measurement What was measured.
 * @returns {string} For example `Start: Time 40% to 58% less` or `2 figures better, 1 worse`.
 */
export function headVerdict(measurement) {
	const { better = [], worse = [] } = Object.groupBy(countedIn(measurement), findingOf);
	const clear = [...better, ...worse];

	if (clear.length === 0) {
		return 'No figure is clearly better or worse';
	}

	if (clear.length === 1) {
		return clear[0].said();
	}

	if (better.length === 0) {
		return `${plural(worse.length, 'figure')} worse`;
	}

	return `${plural(better.length, 'figure')} better${worse.length > 0 ? `, ${worse.length} worse` : ''}`;
}

/**
 * Says how many figures got better or worse, and how many show nothing.
 *
 * @param {import('./performance.mjs').Measurement} measurement What was measured.
 * @returns {string} For example `11 figures: 2 better, 1 worse, 8 with no clear difference.`.
 */
export function describeVerdict(measurement) {
	const figures = countedIn(measurement).map(findingOf);
	const counts = Object.entries(SAID)
		.map(([finding, words]) => [figures.filter((other) => other === finding).length, words])
		.filter(([count]) => count > 0)
		.map(([count, words]) => `${count} ${words}`);

	return `${plural(figures.length, 'figure')}: ${counts.join(', ')}.`;
}
