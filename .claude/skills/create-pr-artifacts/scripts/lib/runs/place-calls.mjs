// Places the calls of a run on numbered steps, which show their order and which were open together, but no time.

/** What happens at a moment, in the order in which things at the same moment count. */
const [ENDS, STARTS, ENDS_AT_ONCE] = [0, 1, 2];

/**
 * Where a call is drawn, as the lines between steps.
 *
 * @typedef {object} Place
 * @property {number} from Where it starts.
 * @property {number} to Where it ends, which is always later.
 * @property {number | null} pausedFrom Where the pause before it starts, or `null` when the caller did not pause.
 */

/** Lists when each call starts and ends, in order. */
function listMoments(calls) {
	return calls
		.flatMap(({ start, end }, index) => [
			{ index, time: start, is: STARTS },
			{ index, time: end, is: end > start ? ENDS : ENDS_AT_ONCE },
		])
		.sort((one, other) => one.time - other.time || one.is - other.is);
}

/**
 * Places calls on steps. Calls that start with no end between them start together, and those that end with no start between
 * them end together. A pause takes a step of its own.
 *
 * @param {import('./read-calls.mjs').ReadCall[]} calls The calls of one run.
 * @returns {{ places: Place[], steps: number }} The place of each call, and how many steps there are.
 */
export function placeCalls(calls) {
	const places = calls.map(() => ({ from: 0, to: 0, pausedFrom: null }));
	let step = 0;
	let isEnding = true;

	for (const { index, is } of listMoments(calls)) {
		const { follows, waitedMs } = calls[index];

		if (is === STARTS) {
			const pausedFrom = waitedMs > 0 ? places[follows].to : null;

			step += Number(pausedFrom === step);
			Object.assign(places[index], { from: step, pausedFrom });
		} else {
			step += Number(!isEnding);
			places[index].to = step;
		}

		isEnding = is !== STARTS;
	}

	return { places, steps: step };
}
