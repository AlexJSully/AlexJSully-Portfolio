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

	it('finds a difference beyond the part of the content that is kept', () => {
		const sends = (...contents) =>
			contents.map((content) => run([madeCall('/a', 0, { sent: 'same start', content })]));
		const { head, differences } = compareRuns({ base: sends('1', '1'), head: sends('2', '2') });

		assert.deepEqual([differences, head.marks[0].sendsElse], [['sent'], true]);
		assert.deepEqual(compareRuns({ base: sends('1', '1'), head: sends('1', '1') }).differences, []);
	});

	it('takes content that differs in every run of a commit for no difference between the two', () => {
		const sends = (...contents) =>
			contents.map((content) => run([madeCall('/a', 0, { sent: 'same start', content })]));

		assert.deepEqual(compareRuns({ base: sends('1', '2'), head: sends('3', '4') }).differences, []);
		assert.deepEqual(compareRuns({ base: sends('1', '1'), head: sends('3', '4') }).differences, []);
	});

	it('takes an id that is new in every run for no difference, and still finds what else a call sends', () => {
		let id = 0;
		const sends = (days, write = JSON.stringify) =>
			[1, 2].map(() => {
				id += 1;

				const sent = write({ id: `r${id}`, days: [days] });

				return run([madeCall('/a', 0, { sent, content: sent, headers: { 'x-request': `r${id}` } })]);
			});
		const asForm = ({ id: name, days }) => `id=${name}&days=${days}`;

		assert.deepEqual(compareRuns({ base: sends(1), head: sends(1) }).differences, []);
		assert.deepEqual(compareRuns({ base: sends(1), head: sends(2) }).differences, ['sent']);
		assert.deepEqual(compareRuns({ base: sends(1, asForm), head: sends(1, asForm) }).differences, []);
		assert.deepEqual(compareRuns({ base: sends(1, asForm), head: sends(2, asForm) }).differences, ['sent']);
	});

	it('writes the headers of a call above its content', () => {
		assert.equal(sentOf({ headers: { 'x-key': 'k' }, sent: '{}' }), 'x-key: k\n{}');
	});
});
