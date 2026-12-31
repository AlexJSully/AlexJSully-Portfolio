// Says what a performance comparison found, in the heading of its page and in the sentence under it.
import { plural } from '../text/html.mjs';
import {
	SMALLEST_SHARE,
	formatBytes,
	formatOf,
	formatRange,
	isClear,
	isUnchanged,
	limitsOf,
	sayName,
	sayPair,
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
			range: () => {
				const [older, newer] = sayPair([before, after], formatBytes);

				return `The files take ${older} before, and ${newer} after.`;
			},
		},
	];
}

/** Returns every figure that is counted: all but those of the whole program around a measured part. */
const countedIn = ({ built, pageLoad, pageRuns, timings }) => [
	...[...timings, ...pageRuns]
		.filter(({ around }) => !around)
		.map((series) => ({
			...series,
			said: () => `${series.group}: ${sayName(series)} ${sayRunsShare(series)}`,
			range: () => {
				const [before, after] = [series.base, series.head].map((runs) => formatRange(runs, formatOf(series)));

				return `The runs gave ${before} before, and ${after} after.`;
			},
		})),
	...sizeOf(built, 'Built files'),
	...sizeOf(pageLoad, 'First load'),
];

/** Returns the figures that are better, those that are worse, and both together. */
function clearIn(figures) {
	const { better = [], worse = [] } = Object.groupBy(figures, findingOf);

	return { better, worse, clear: [...better, ...worse] };
}

/**
 * Names the result: the figure that is better or worse when it is the only one, and otherwise how many there are of each.
 *
 * @param {import('./performance.mjs').Measurement} measurement What was measured.
 * @returns {string} For example `Start: Time 40% to 58% less` or `2 figures better, 1 worse`.
 */
export function headVerdict(measurement) {
	const { better, worse, clear } = clearIn(countedIn(measurement));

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
 * Says what the runs gave when one figure is better or worse, which the heading then names, and how many of several figures
 * got better or worse, or show nothing.
 *
 * @param {import('./performance.mjs').Measurement} measurement What was measured.
 * @returns {string} For example `11 figures: 2 better, 1 worse, 8 with no clear difference.`.
 */
export function describeVerdict(measurement) {
	const counted = countedIn(measurement);
	const { clear } = clearIn(counted);
	const figures = counted.map(findingOf);
	const range = clear.length === 1 ? clear[0].range() : '';
	const counts = Object.entries(SAID)
		.map(([finding, words]) => [figures.filter((other) => other === finding).length, words])
		.filter(([count]) => count > 0)
		.map(([count, words]) => `${count} ${words}`);

	return range && figures.length === 1
		? range
		: `${range && `${range} `}${plural(figures.length, 'figure')}: ${counts.join(', ')}.`;
}
