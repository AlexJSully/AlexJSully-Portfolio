// Repeats the same work on both commits in turn, and collects each figure of every run.
import { CliError } from '../core/cli-error.mjs';

/**
 * One figure, measured repeatedly on both commits.
 *
 * @typedef {object} Series
 * @property {string} group What was measured, with code in backticks.
 * @property {string} name The figure, such as `Time`.
 * @property {string} about What the figure is.
 * @property {'ms' | 'simulated ms' | 'bytes' | 'count' | 'fps' | 'score'} unit Unit of every value. `simulated ms` is time that
 *     passes only inside a simulation.
 * @property {'less' | 'more' | 'neither'} [better] Which direction is an improvement; `less` when left out.
 * @property {number[]} base One value per counted run of the base commit.
 * @property {number[]} head One value per counted run of the head commit.
 * @property {{ base: [number, number][], head: [number, number][] }} [trace] The course of one run of each commit, as times in
 *     milliseconds with their values.
 * @property {boolean} [isOwn] Whether the measured command printed it, and nothing outside measured it.
 * @property {boolean} [around] Whether it covers a whole command that also reports figures of its own.
 */

/** Returns the middle value of a list of numbers. */
export function median(values) {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);

	return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Names the commit in a problem that `measure` reports.
 *
 * @template T
 * @param {string} side `base` or `head`.
 * @param {() => Promise<T>} measure The work.
 * @returns {Promise<T>} What it returns.
 */
export async function onCommit(side, measure) {
	try {
		return await measure();
	} catch (error) {
		if (!(error instanceof CliError)) {
			throw error;
		}

		// What a program printed stands below the first line.
		const [first, ...printed] = error.message.split('\n');
		const named = `${first.replace(/:$/, '')} on the ${side} commit${printed.length > 0 ? ':' : ''}`;

		throw new CliError([named, ...printed].join('\n'));
	}
}

/**
 * Runs `sample` on each commit in turn, so that a busy moment affects both.
 *
 * @template T
 * @param {{ fewest: number, most: number }} runs Counted runs of each commit.
 * @param {() => boolean} mayContinue Whether there is time for runs beyond the fewest.
 * @param {(side: string) => Promise<T>} sample Does the work once.
 * @param {string[]} [sides] The commits to run it on.
 * @returns {Promise<{ base: T[], head: T[] }>} What each counted run returned.
 */
export async function alternate({ fewest, most }, mayContinue, sample, sides = ['base', 'head']) {
	const samples = { base: [], head: [] };

	// The first run of each fills caches and is not counted.
	for (let round = 0; round <= most && (round <= fewest || mayContinue()); round += 1) {
		for (const side of round % 2 === 0 ? sides : sides.toReversed()) {
			const result = await onCommit(side, () => sample(side));

			if (round > 0) {
				samples[side].push(result);
			}
		}
	}

	return samples;
}

/**
 * Returns the course of a figure in the run of each commit whose figure is in the middle.
 *
 * @param {Record<'base' | 'head', object[]>} samples The runs of each commit.
 * @param {string} key The figure.
 * @returns {Pick<Series, 'trace'>} The course, or nothing for a figure that has none.
 */
function traceOf({ base, head }, key) {
	const middleOf = (runs) =>
		runs.toSorted((one, other) => one[key] - other[key])[Math.floor(runs.length / 2)]?.traces?.[key];
	const trace = { base: middleOf(base), head: middleOf(head) };

	return trace.base && trace.head ? { trace } : {};
}

/**
 * Requires that no figure is below zero, because no time, size or count can be. A project can print a difference of its own.
 */
function requirePossible({ name, isOwn, base, head }) {
	const impossible = [...base, ...head].find((value) => value < 0);

	if (!isOwn && impossible !== undefined) {
		throw Object.assign(
			new CliError(
				`"${name}" came out as ${impossible}, which no measurement can be, so nothing of it may be shown. Report this as a defect of these scripts, with the steps that were measured`,
			),
			{ isUnfair: true },
		);
	}
}

/**
 * Turns samples into one series per figure, leaving out a figure that some run did not report.
 *
 * @param {{ base: object[], head: object[] }} samples The runs of each commit, each with the courses of its figures in
 *     `traces` where it has them.
 * @param {(Omit<Series, 'base' | 'head'> & { key: string })[]} figures The figures, each with its key in a sample.
 * @returns {Series[]} The series.
 * @throws {CliError} When a figure that these scripts measured is below zero.
 */
export function toSeries(samples, figures) {
	const all = figures
		.map(({ key, ...figure }) => ({
			...figure,
			base: samples.base.map((sample) => sample[key]),
			head: samples.head.map((sample) => sample[key]),
			...traceOf(samples, key),
		}))
		.filter(({ base, head }) => [...base, ...head].every(Number.isFinite));

	all.forEach(requirePossible);

	return all;
}
