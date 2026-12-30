import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { madeCall as call } from '../../test-support/calls.mjs';
import { placeCalls } from './place-calls.mjs';
import { readCalls } from './read-calls.mjs';

/** Writes each place as `from-to`, with where its pause starts. */
const placed = (...calls) =>
	placeCalls(readCalls(calls)).places.map(
		({ from, to, pausedFrom }) => `${from}-${to}${pausedFrom === null ? '' : ` paused from ${pausedFrom}`}`,
	);

describe('placeCalls', () => {
	it('puts calls that follow each other on steps of their own', () =>
		assert.deepEqual(placed(call('/a', 0), call('/b', 10), call('/c', 25)), ['0-1', '1-2', '2-3']));

	it('puts calls that are open together on one step, however far apart they start', () =>
		assert.deepEqual(placed(call('/a', 0), call('/b', 1), call('/c', 9)), ['0-1', '0-1', '0-1']));

	it('draws a call across the others that come and go while it is open', () =>
		assert.deepEqual(placed(call('/a', 0, { end: 50 }), call('/b', 0), call('/c', 12)), ['0-2', '0-1', '1-2']));

	it('gives the pause before a new attempt a step, also while another call is open', () => {
		const failed = call('/a', 0, { status: 503 });

		assert.deepEqual(placed(failed, call('/a', 200)), ['0-1', '2-3 paused from 1']);
		assert.deepEqual(placed(failed, call('/b', 20, { end: 300 }), call('/a', 200)), [
			'0-1',
			'1-3',
			'2-3 paused from 1',
		]);
	});

	it('gives a new attempt without a pause no step for one', () =>
		assert.deepEqual(placed(call('/a', 0, { status: 503 }), call('/a', 12)), ['0-1', '1-2']));

	it('gives a call that ends as it starts a step, and nothing to no call', () => {
		assert.deepEqual(placed(call('/a', 0, { end: NaN }), call('/b', 5)), ['0-1', '1-2']);
		assert.deepEqual(placeCalls([]), { places: [], steps: 0 });
	});

	it('is the same however long the answers take', () => {
		const chain = (ms) => [0, 1, 2].map((at) => call(`/${at}`, at * ms, { end: (at + 1) * ms }));

		assert.deepEqual(placed(...chain(10)), placed(...chain(900)));
	});
});
