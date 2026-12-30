// Says in words how the calls of both commits compare.
import { formatMs } from '../performance/figures.mjs';
import { plural } from '../text/html.mjs';

/** Writes a number of retries. */
const sayRetries = (count) => (count === 1 ? '1 retry' : `${count} retries`);

/** What each difference is called, in the order in which a reader wants to know it. */
const SAY = {
	calls: ({ base, head }) =>
		head.calls === 0
			? `no call at all instead of ${base.calls}`
			: `${plural(head.calls, 'call')} instead of ${base.calls || 'none'}`,
	retries: ({ base, head }) =>
		head.retries === 0
			? 'no retry after a failure any more'
			: `${sayRetries(head.retries)} after a failure, ${base.retries === 0 ? 'and none before' : `was ${base.retries}`}`,
	again: ({ base, head }) =>
		head.again === 0
			? `no call is repeated any more, was ${base.again}`
			: `${plural(head.again, 'call')} repeated without a failure, was ${base.again}`,
	waitedMs: ({ base, head }) =>
		`${head.waitedMs > 0 ? `a pause of ${formatMs(head.waitedMs)}` : 'no pause'} before retries${base.waitedMs > 0 ? `, was ${formatMs(base.waitedMs)}` : ''}`,
	atOnce: ({ base, head }) => `up to ${head.atOnce} at the same time, was ${base.atOnce}`,
	failed: ({ base, head }) => `${plural(head.failed, 'failed call')}, was ${base.failed}`,
	sent: () => 'something else is sent',
};

/** The most differences that one sentence names. */
const MOST_NAMED = 3;

/**
 * Says what differs between the calls of both commits.
 *
 * @param {ReturnType<typeof import('../../lib/runs/compare-runs.mjs').compareRuns>} compared Both commits.
 * @returns {string} A sentence without its end, such as `3 calls instead of 1; 2 retries after a failure, and none before`.
 */
export function describeCalls({ base, head, differences }) {
	const figures = { base: base.figures, head: head.figures };
	const named = Object.keys(SAY).filter((name) => differences.includes(name));

	if (named.length > 0) {
		return named
			.slice(0, MOST_NAMED)
			.map((name) => SAY[name](figures))
			.join('; ');
	}

	if (differences.includes('order')) {
		const calls = plural(head.calls.length, 'call');
		const others = head.marks.filter(({ change }) => change === 'only').length;

		if (others === 0) {
			return 'the same calls in another order';
		}

		if (others < head.calls.length) {
			return `${others} of ${calls} to another method or address`;
		}

		return `${calls}, to ${others === 1 ? 'another method or address' : 'other methods or addresses'}`;
	}

	return `the same ${head.calls.length === 1 ? 'call' : plural(head.calls.length, 'call')} on both commits`;
}

/** Says how a call ended: its words, and the tone that goes with them. */
export function sayEnd({ status, ended, isFailed }) {
	if (ended === 'left') {
		return { text: 'given up', tone: 'bad', long: 'the caller stopped waiting for the answer' };
	}

	if (ended === 'dropped' || status === 0) {
		return { text: 'no answer', tone: 'bad', long: 'the connection closed without an answer' };
	}

	if (isFailed) {
		return { text: `${status} failed`, tone: 'bad', long: `status ${status}, a failure of the service` };
	}

	return status >= 400
		? { text: `${status} refused`, tone: 'worse', long: `status ${status}, the service refused it` }
		: { text: String(status), tone: 'good', long: `status ${status}, answered` };
}

/**
 * The figures of a commit, with how each is written beside its name, and in a sentence. How long the calls take is not
 * among them, because a stand-in answers.
 */
const FIGURES = {
	calls: ['Calls', String, (count) => plural(count, 'call')],
	retries: ['Retries after a failure', String, (count) => `${sayRetries(count)} after a failure`],
	again: ['Repeated without a failure', String, (count) => `${plural(count, 'call')} repeated without a failure`],
	failed: ['Failed calls', String, (count) => plural(count, 'failed call')],
	atOnce: ['Most at the same time', String, (count) => `at most ${plural(count, 'call')} at the same time`],
	waitedMs: [
		'Pause before retries',
		(ms) => (ms > 0 ? formatMs(ms) : 'none'),
		(ms) => (ms > 0 ? `a pause of ${formatMs(ms)} before retries` : 'no pause before retries'),
	],
};

/**
 * Returns the figures of both commits, each with whether it differs.
 *
 * @param {ReturnType<typeof import('../../lib/runs/compare-runs.mjs').compareRuns>} compared Both commits.
 * @returns {{ name: string, before: string, after: string, said: [string, string], differs: boolean }[]} The figures, with
 *     `said` for each commit in the words of a sentence.
 */
export function listFigures({ base, head, differences }) {
	return Object.entries(FIGURES).map(([key, [name, format, say]]) => ({
		name,
		before: format(base.figures[key]),
		after: format(head.figures[key]),
		said: [say(base.figures[key]), say(head.figures[key])],
		differs: differences.includes(key),
	}));
}
