// Compares what the runs of a situation came to on both commits, and picks the run that a page shows.
import { isClear } from '../../render/performance/figures.mjs';
import { addUp, addressOf, compareCalls, fingerprintOf } from './read-calls.mjs';

/** The least difference between two pauses of the caller that counts, in milliseconds. */
const LEAST_PAUSE_MS = 15;

/**
 * One commit in one situation.
 *
 * @typedef {object} Side
 * @property {import('./read-calls.mjs').ReadCall[]} calls The calls of the run that is shown.
 * @property {(import('./read-calls.mjs').Comparison & { sendsElse?: boolean })[]} marks How each of them compares with the
 *     other commit. On head, `sendsElse` says that it sends something else than its partner does.
 * @property {ReturnType<typeof addUp>} figures What they come to.
 * @property {import('./run-case.mjs').Outcome} outcome What came out.
 * @property {number} runs How many runs were counted.
 * @property {boolean} varies Whether the runs did not all make the same calls.
 */

/** Returns the first run whose calls are those of the most runs. */
function mostCommonOf(outcomes) {
	const kindOf = ({ calls }) => {
		const { retries, atOnce } = addUp(calls);

		return JSON.stringify([fingerprintOf(calls), retries, atOnce]);
	};
	const alike = Object.values(Object.groupBy(outcomes, kindOf));

	return alike.reduce((most, some) => (some.length > most.length ? some : most))[0];
}

/** Returns a text for what a call sends, with its headers. */
export function sentOf({ sent, headers }) {
	return [...Object.entries(headers).map(([name, value]) => `${name}: ${value}`), sent].filter(Boolean).join('\n');
}

/** Returns each value inside a value of JSON as text, by where it is. */
const leavesOf = (value, at) =>
	typeof value === 'object' && value !== null
		? Object.entries(value).flatMap(([name, inner]) => leavesOf(inner, `${at}/${name}`))
		: [[at, JSON.stringify(value)]];

/** Returns the parts of a text: the values of JSON, or its lines and the fields of a form. */
function splitText(text) {
	try {
		return leavesOf(JSON.parse(text), 'value');
	} catch (error) {
		if (!(error instanceof SyntaxError)) {
			throw error;
		}

		return text.split(/[\n&]/).map((part, index) => [`part ${index}`, part]);
	}
}

/** The parts of each call, which every comparison of one part reads again. */
const PARTS = new WeakMap();

/** Returns what a call sends by parts, of which each can vary by itself, with what identifies all of it. */
function partsOf(call) {
	if (!PARTS.has(call)) {
		const { headers, whole, content } = call;

		PARTS.set(
			call,
			Object.fromEntries([
				...Object.entries(headers).map(([name, value]) => [`header ${name}`, value]),
				...splitText(whole),
				['all', content],
			]),
		);
	}

	return PARTS.get(call);
}

/** Returns whether every run of a commit sends the same in one part to the address of a call, however often. */
function isSteady(outcomes, call, part) {
	const address = addressOf(call);
	const sent = outcomes.map(({ calls }) => {
		const values = calls.filter((other) => addressOf(other) === address).map((other) => partsOf(other)[part]);

		return JSON.stringify([...new Set(values)].sort());
	});

	return new Set(sent).size === 1;
}

/**
 * Returns whether a call sends something else than before. A part counts when it is the same in every run of its commit,
 * because a time or a random value differs by itself.
 */
function isSentElse(outcomes, before, after) {
	const [older, newer] = [before, after].map(partsOf);

	return Object.keys({ ...older, ...newer }).some(
		(part) =>
			older[part] !== newer[part] &&
			isSteady(outcomes.base, before, part) &&
			isSteady(outcomes.head, after, part),
	);
}

/**
 * Returns whether the order of the calls differs by more than it varies by itself: every run of one commit calls some address
 * more often than every run of the other, or each commit keeps to one order of its own.
 */
function isOrderElse(outcomes) {
	const listed = [outcomes.base, outcomes.head].map((runs) => runs.map(({ calls }) => calls.map(addressOf)));
	const countIn = (runs, address) => runs.map((list) => list.filter((other) => other === address).length);
	const isMoreOften = [...new Set(listed.flat(2))].some((address) =>
		isClear({ base: countIn(listed[0], address), head: countIn(listed[1], address) }),
	);
	const [base, head] = listed.map((runs) => new Set(runs.map((list) => JSON.stringify(list))));

	return isMoreOften || (base.size === 1 && head.size === 1 && [...base][0] !== [...head][0]);
}

/** Returns whether a figure of every run of one commit is above that of every run of the other, by at least so much. */
function differsInEveryRun(outcomes, key, least) {
	const [base, head] = [outcomes.base, outcomes.head].map((runs) => runs.map(({ calls }) => addUp(calls)[key]));

	return Math.max(Math.min(...head) - Math.max(...base), Math.min(...base) - Math.max(...head)) >= least;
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
	const shown = { base: mostCommonOf(outcomes.base), head: mostCommonOf(outcomes.head) };
	const compared = compareCalls(shown.base.calls, shown.head.calls);
	const marks = {
		base: compared.base,
		head: compared.head.map((mark, index) => ({
			...mark,
			sendsElse:
				mark.partner !== null && isSentElse(outcomes, shown.base.calls[mark.partner], shown.head.calls[index]),
		})),
	};
	const sideOf = (side) => ({
		calls: shown[side].calls,
		marks: marks[side],
		outcome: shown[side],
		runs: outcomes[side].length,
		varies: new Set(outcomes[side].map(({ calls }) => fingerprintOf(calls))).size > 1,
		figures: addUp(shown[side].calls),
	});
	const [base, head] = [sideOf('base'), sideOf('head')];
	const counted = ['calls', 'retries', 'again', 'failed', 'bytesSent', 'atOnce'];
	const isSameOutcome = ['text', 'exit'].every((key) => shown.base[key] === shown.head[key]);

	return {
		base,
		head,
		differences: [
			...counted.filter((key) => differsInEveryRun(outcomes, key, 1)),
			...(differsInEveryRun(outcomes, 'waitedMs', LEAST_PAUSE_MS) ? ['waitedMs'] : []),
			...(isOrderElse(outcomes) ? ['order'] : []),
			...(marks.head.some(({ sendsElse }) => sendsElse) ? ['sent'] : []),
			...(isSameOutcome ? [] : ['outcome']),
		],
	};
}
