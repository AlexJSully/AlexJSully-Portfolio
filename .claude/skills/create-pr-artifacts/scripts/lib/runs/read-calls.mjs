// Reads what a list of calls says: which are repeated after a failure, which are asked twice, how many run at once, and
// which only one commit makes.

/**
 * Returns whether a call got no answer, or one after which asking again can help.
 *
 * @param {Pick<import('./stand-in.mjs').Call, 'status'>} call The call.
 * @returns {boolean} `true` for no answer, a timeout, too many requests, and an error of the server.
 */
export const isFailed = ({ status }) => status === 0 || status === 408 || status === 429 || status >= 500;

/** The longest pause in milliseconds that is only the caller's own work, and no wait. */
const NO_WAIT_MS = 5;

/**
 * A call with what those before it say about it.
 *
 * @typedef {import('./stand-in.mjs').Call & { number: number, retry: number, follows: number | null, waitedMs: number, isAgain: boolean, isFailed: boolean, leaves: string | null }} ReadCall
 *     `retry` counts the attempts before it that failed, `follows` is the place of the last of them, `waitedMs` is how long the
 *     caller paused after that, and `isAgain` says that the same call was made before, and had not failed by then. `leaves` is
 *     the service whose call failed right before this one, and was not retried, when this is the first call to another one.
 */

/** What makes two calls the same one. */
const identify = ({ service, method, path, content }) => JSON.stringify([service, method, path, content]);

/** Returns the service that the caller turned away from with a call, if there is one. */
function findLeft(calls, { service, start, number }) {
	const before = calls.filter((other) => other.number < number);
	const last = before
		.filter(({ end }) => end <= start)
		.reduce((latest, other) => (latest && latest.end > other.end ? latest : other), null);
	const isNew = before.every((other) => other.service !== service);
	const isLeft = last?.isFailed && calls.every(({ follows }) => follows !== last.number - 1);

	return isNew && isLeft ? last.service : null;
}

/**
 * Reads the calls of one run.
 *
 * @param {import('./stand-in.mjs').Call[]} calls The calls.
 * @returns {ReadCall[]} The calls in the order in which they were made, with times that start at the first.
 */
export function readCalls(calls) {
	const sorted = calls.toSorted((one, other) => one.start - other.start);
	const first = sorted[0]?.start ?? 0;
	const latest = new Map();

	const read = sorted.map((call, index) => {
		const key = identify(call);
		// A call that began while the last one was still open is no answer to its failure.
		const last = latest.get(key);
		const isAfter = last && last.end <= call.start;
		const isRetry = Boolean(isAfter && last.isFailed);
		const pauseMs = isRetry ? call.start - last.end : 0;
		const own = {
			...call,
			start: call.start - first,
			end: (Number.isNaN(call.end) ? call.start : call.end) - first,
			number: index + 1,
			retry: isRetry ? last.retry + 1 : 0,
			follows: isRetry ? last.index : null,
			waitedMs: pauseMs > NO_WAIT_MS ? pauseMs : 0,
			isAgain: Boolean(last) && !isRetry,
			isFailed: isFailed(call),
		};

		latest.set(key, { index, end: call.end, isFailed: own.isFailed, retry: own.retry });

		return own;
	});

	return read.map((call) => ({ ...call, leaves: findLeft(read, call) }));
}

/** Returns the most calls that were open at the same time. */
function mostAtOnce(calls) {
	return Math.max(
		0,
		...calls.map(({ start }) => calls.filter((other) => other.start <= start && other.end > start).length),
	);
}

/**
 * Adds up what the calls of one run come to, without what depends on the answers of a stand-in: how long these take, and how
 * large they are.
 *
 * @param {ReadCall[]} calls The calls.
 * @returns {{ calls: number, retries: number, again: number, failed: number, atOnce: number, waitedMs: number, bytesSent: number }}
 *     The figures.
 */
export function addUp(calls) {
	const sum = (of) => calls.reduce((total, call) => total + of(call), 0);

	return {
		calls: calls.length,
		retries: sum(({ retry }) => Number(retry > 0)),
		again: sum(({ isAgain }) => Number(isAgain)),
		failed: sum((call) => Number(call.isFailed)),
		atOnce: mostAtOnce(calls),
		waitedMs: sum(({ waitedMs }) => waitedMs),
		bytesSent: sum(({ bytesSent }) => bytesSent),
	};
}

/**
 * How a call compares with those of the other commit.
 *
 * @typedef {{ change: 'same' | 'moved' | 'only', partner: number | null }} Comparison `only` says that the other commit does
 *     not make it, and `partner` is the place of the same call there.
 */

/**
 * Returns what makes a call of one commit the same one on the other, which can send something else.
 *
 * @param {import('./stand-in.mjs').Call} call The call.
 * @returns {string} The same text for the same service, method and address.
 */
export const addressOf = ({ service, method, path }) => JSON.stringify([service, method, path]);

/** Returns the length of the longest order that the ends of two lists have in common, from each pair of places. */
function measureCommon(older, newer) {
	const lengths = Array.from({ length: older.length + 1 }, () => Array(newer.length + 1).fill(0));

	for (let row = older.length - 1; row >= 0; row -= 1) {
		for (let column = newer.length - 1; column >= 0; column -= 1) {
			lengths[row][column] =
				older[row] === newer[column]
					? lengths[row + 1][column + 1] + 1
					: Math.max(lengths[row + 1][column], lengths[row][column + 1]);
		}
	}

	return lengths;
}

/**
 * Compares the calls of both commits by their order.
 *
 * @param {ReadCall[]} base The calls of the base commit.
 * @param {ReadCall[]} head The calls of the head commit.
 * @returns {{ base: Comparison[], head: Comparison[] }} One comparison for each call.
 */
export function compareCalls(base, head) {
	const [older, newer] = [base, head].map((calls) => calls.map(addressOf));
	const lengths = measureCommon(older, newer);
	const result = { base: Array(older.length), head: Array(newer.length) };
	const pair = (row, column, change) => {
		result.base[row] = { change, partner: column };
		result.head[column] = { change, partner: row };
	};
	let [row, column] = [0, 0];

	while (row < older.length && column < newer.length) {
		if (older[row] === newer[column]) {
			pair(row, column, 'same');
			row += 1;
			column += 1;
		} else if (lengths[row + 1][column] >= lengths[row][column + 1]) {
			row += 1;
		} else {
			column += 1;
		}
	}

	older.forEach((address, from) => {
		const to = newer.findIndex((other, index) => other === address && !result.head[index]);

		if (!result.base[from] && to !== -1) {
			pair(from, to, 'moved');
		}
	});

	const orOnly = (comparisons) => Array.from(comparisons, (found) => found ?? { change: 'only', partner: null });

	return { base: orOnly(result.base), head: orOnly(result.head) };
}

/**
 * Identifies what a run called and what it got, without any time, to tell a change from what varies by itself.
 *
 * @param {ReadCall[]} calls The calls.
 * @returns {string} The same text for the same calls. Those that overlap can come in any order.
 */
export function fingerprintOf(calls) {
	return JSON.stringify(calls.map((call) => [identify(call), call.status, call.ended]).toSorted());
}
