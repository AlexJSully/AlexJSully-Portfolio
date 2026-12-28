import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { madeCall } from '../../test-support/calls.mjs';
import { compareRuns, sentOf } from './compare-runs.mjs';
import { readCalls } from './read-calls.mjs';

/** One run that made these calls. */
const run = (calls, rest = {}) => ({ calls: readCalls(calls), text: 'ok', exit: 0, ...rest });

describe('comparing the runs of both commits', () => {
	it('names every figure that differs, and draws the run with the middle time', () => {
		const slow = [madeCall('/a', 0, { status: 503 }), madeCall('/a', 200)];
		const { base, head, differences } = compareRuns({
			base: [run([madeCall('/a', 0, { status: 503 })], { text: 'no', exit: 1 })],
			head: [run([slow[0], madeCall('/a', 300)]), run(slow), run([slow[0], madeCall('/a', 100)])],
		});

		assert.deepEqual(differences, ['calls', 'retries', 'bytesReceived', 'waitedMs', 'spanMs', 'order', 'outcome']);
		assert.deepEqual([head.calls[1].start, head.figures.spanMs, head.runs, base.runs], [200, 210, 3, 1]);
		assert.deepEqual(
			head.marks.map(({ change }) => change),
			['same', 'only'],
		);
	});

	it('takes a time that overlaps or barely differs for the same', () => {
		const lasting = (...times) => times.map((ms) => run([madeCall('/a', 0, { end: ms })]));

		assert.deepEqual(compareRuns({ base: lasting(10, 60), head: lasting(50, 90) }).differences, []);
		assert.deepEqual(compareRuns({ base: lasting(10, 11), head: lasting(20, 21) }).differences, []);
		assert.deepEqual(compareRuns({ base: lasting(10, 11), head: lasting(40, 41) }).differences, ['spanMs']);
	});

	it('says when a call sends something else, and when the runs of a commit differ among themselves', () => {
		const { base, head } = compareRuns({
			base: [run([madeCall('/a', 0)])],
			head: [run([madeCall('/a', 0)]), run([])],
		});

		assert.deepEqual([base.varies, head.varies], [false, true]);
		assert.deepEqual(
			compareRuns({
				base: [run([madeCall('/a', 0, { sent: '1' })])],
				head: [run([madeCall('/a', 0, { sent: '2' })])],
			}).differences,
			['sent'],
		);
	});

	it('writes the headers of a call above its content', () => {
		assert.equal(sentOf({ headers: { 'x-key': 'k' }, sent: '{}' }), 'x-key: k\n{}');
	});
});
