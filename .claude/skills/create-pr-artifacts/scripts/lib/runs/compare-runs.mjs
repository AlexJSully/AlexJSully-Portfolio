// Compares what the runs of a situation came to on both commits, and picks the run that a page shows.
import { isClear } from '../../render/performance/figures.mjs';
import { median } from '../measure/series.mjs';
import { addUp, addressOf, compareCalls, fingerprintOf } from './read-calls.mjs';

/** A difference in time that is shorter than this many milliseconds is not one. */
const LEAST_MS = 15;

/**
 * One commit in one situation.
 *
 * @typedef {object} Side
 * @property {import('./read-calls.mjs').ReadCall[]} calls The calls of the run that is shown.
 * @property {(import('./read-calls.mjs').Comparison & { sendsElse?: boolean })[]} marks How each of them compares with the
 *     other commit. On head, `sendsElse` says that it sends something else than its partner does.
 * @property {ReturnType<typeof addUp>} figures What they come to, with the middle time of all runs.
 * @property {import('./run-case.mjs').Outcome} outcome What came out.
 * @property {number} runs How many runs were counted.
 * @property {boolean} varies Whether the runs did not all make the same calls.
 */

/** Returns the run whose calls took the middle time. */
function middleOf(outcomes) {
	const sorted = outcomes.toSorted((one, other) => addUp(one.calls).spanMs - addUp(other.calls).spanMs);

	return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Returns a text for what a call sends, with its headers. */
export function sentOf({ sent, headers }) {
	return [...Object.entries(headers).map(([name, value]) => `${name}: ${value}`), sent].filter(Boolean).join('\n');
}

/** Returns whether every run of a commit sends the same to the address of a call, however often. */
function isSteady(outcomes, call) {
	const address = addressOf(call);
	const sent = outcomes.map(({ calls }) => {
		const contents = calls.filter((other) => addressOf(other) === address).map(({ content }) => content);

		return JSON.stringify([...new Set(contents)].sort());
	});

	return new Set(sent).size === 1;
}

/**
 * Returns whether a call sends something else than before. Content that differs only outside of the part that is kept
 * counts when it is the same in every run of its commit, because a time or a random value differs by itself.
 */
function isSentElse(outcomes, before, after) {
	return (
		sentOf(before) !== sentOf(after) ||
		(before.content !== after.content && isSteady(outcomes.base, before) && isSteady(outcomes.head, after))
	);
}

/** Returns whether a time differs in every run, and by enough to matter. */
function differsInTime(runs, key) {
	const values = { base: runs.base.map((run) => run[key]), head: runs.head.map((run) => run[key]) };

	return isClear(values) && Math.abs(median(values.base) - median(values.head)) >= LEAST_MS;
}

/**
 * Compares both commits in one situation.
 *
 * @param {{ base: import('./run-case.mjs').Outcome[], head: import('./run-case.mjs').Outcome[] }} outcomes What came out of
 *     each counted run.
 * @returns {{ base: Side, head: Side, differences: string[] }} Both commits, and the names of the figures that differ, with
 *     `order`, `sent` and `outcome` among them.
 */
export function compareRuns(outcomes) {
	const shown = { base: middleOf(outcomes.base), head: middleOf(outcomes.head) };
	const compared = compareCalls(shown.base.calls, shown.head.calls);
	const marks = {
		base: compared.base,
		head: compared.head.map((mark, index) => ({
			...mark,
			sendsElse:
				mark.partner !== null && isSentElse(outcomes, shown.base.calls[mark.partner], shown.head.calls[index]),
		})),
	};
	const all = {
		base: outcomes.base.map(({ calls }) => addUp(calls)),
		head: outcomes.head.map(({ calls }) => addUp(calls)),
	};
	const sideOf = (side) => ({
		calls: shown[side].calls,
		marks: marks[side],
		outcome: shown[side],
		runs: outcomes[side].length,
		varies: new Set(outcomes[side].map(({ calls }) => fingerprintOf(calls))).size > 1,
		figures: { ...addUp(shown[side].calls), spanMs: median(all[side].map(({ spanMs }) => spanMs)) },
	});
	const [base, head] = [sideOf('base'), sideOf('head')];
	const counted = ['calls', 'retries', 'again', 'failed', 'atOnce', 'bytesSent', 'bytesReceived'];
	const isSameOutcome = ['text', 'exit'].every((key) => shown.base[key] === shown.head[key]);

	return {
		base,
		head,
		differences: [
			...counted.filter((key) => base.figures[key] !== head.figures[key]),
			...['waitedMs', 'spanMs'].filter((key) => differsInTime(all, key)),
			...(marks.head.some(({ change }) => change !== 'same') || marks.base.some(({ change }) => change === 'only')
				? ['order']
				: []),
			...(marks.head.some(({ sendsElse }) => sendsElse) ? ['sent'] : []),
			...(isSameOutcome ? [] : ['outcome']),
		],
	};
}
