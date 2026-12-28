// Says in words how the calls of both commits compare.
import { plural } from '../page.mjs';
import { formatMs } from '../performance/figures.mjs';

/** What each difference is called, in the order in which a reader wants to know it. */
const SAY = {
	calls: ({ base, head }) =>
		head.calls === 0
			? `no call at all instead of ${base.calls}`
			: `${plural(head.calls, 'call')} instead of ${base.calls || 'none'}`,
	retries: ({ base, head }) =>
		head.retries === 0
			? 'no new attempt after a failure any more'
			: `${plural(head.retries, 'new attempt')} after a failure, ${base.retries === 0 ? 'and none before' : `was ${base.retries}`}`,
	again: ({ base, head }) =>
		head.again === 0
			? `no call is repeated any more, was ${base.again}`
			: `${plural(head.again, 'call')} repeated though already answered, was ${base.again}`,
	waitedMs: ({ base, head }) =>
		`${formatMs(head.waitedMs)} of waiting between attempts${base.waitedMs > 0 ? `, was ${formatMs(base.waitedMs)}` : ''}`,
	atOnce: ({ base, head }) => `up to ${head.atOnce} at the same time, was ${base.atOnce}`,
	failed: ({ base, head }) => `${plural(head.failed, 'failed call')}, was ${base.failed}`,
	spanMs: ({ base, head }) => `all answered after ${formatMs(head.spanMs)}, was ${formatMs(base.spanMs)}`,
	sent: () => 'something else is sent',
};

/** The most differences that one sentence names. */
const MOST_NAMED = 3;

/**
 * Says what differs between the calls of both commits.
 *
 * @param {ReturnType<typeof import('../../lib/runs/compare-runs.mjs').compareRuns>} compared Both commits.
 * @returns {string} A sentence without its end, such as `3 calls instead of 1, 2 new attempts after a failure, and none before`.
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
		const isMoved = head.marks.every(({ change }) => change !== 'only');

		return isMoved ? 'the same calls in another order' : `${plural(head.calls.length, 'call')}, to other addresses`;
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

/** The figures of a commit, with how each is written. */
const FIGURES = {
	calls: ['Calls', String],
	retries: ['New attempts after a failure', String],
	again: ['Repeated though answered', String],
	failed: ['Failed calls', String],
	atOnce: ['Most at the same time', String],
	waitedMs: ['Waiting between attempts', formatMs],
	spanMs: ['First call to last answer', formatMs],
};

/**
 * Returns the figures of both commits, with those that differ apart from those that do not.
 *
 * @param {ReturnType<typeof import('../../lib/runs/compare-runs.mjs').compareRuns>} compared Both commits.
 * @returns {{ name: string, before: string, after: string, differs: boolean }[]} The figures.
 */
export function listFigures({ base, head, differences }) {
	return Object.entries(FIGURES).map(([key, [name, format]]) => ({
		name,
		before: format(base.figures[key]),
		after: format(head.figures[key]),
		differs: differences.includes(key),
	}));
}
