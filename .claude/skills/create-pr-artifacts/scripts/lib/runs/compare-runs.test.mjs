import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { madeCall } from '../../test-support/calls.mjs';
import { compareRuns, sentOf } from './compare-runs.mjs';
import { readCalls } from './read-calls.mjs';

/** One run that made these calls. */
const run = (calls, rest = {}) => ({ calls: readCalls(calls), text: 'ok', exit: 0, ...rest });

describe('comparing the runs of both commits', () => {
	it('names every figure that differs, and draws a run that is like the most others', () => {
		const failed = madeCall('/a', 0, { status: 503 });
		const again = [failed, madeCall('/a', 200)];
		const { base, head, differences } = compareRuns({
			base: [run([failed], { text: 'no', exit: 1 })],
			head: [run([...again, madeCall('/a', 300)]), run(again), run([failed, madeCall('/a', 100)])],
		});

		assert.deepEqual(differences, ['calls', 'retries', 'waitedMs', 'order', 'outcome']);
		assert.deepEqual([head.calls.length, head.figures.waitedMs, head.runs, base.runs], [2, 190, 3, 1]);
		assert.deepEqual(
			head.marks.map(({ change }) => change),
			['same', 'only'],
		);
	});

	it('takes a pause that overlaps or barely differs for the same', () => {
		const pausing = (...times) =>
			times.map((ms) => run([madeCall('/a', 0, { status: 503 }), madeCall('/a', 10 + ms)]));

		assert.deepEqual(compareRuns({ base: pausing(10, 60), head: pausing(50, 90) }).differences, []);
		assert.deepEqual(compareRuns({ base: pausing(10, 11), head: pausing(20, 21) }).differences, []);
		assert.deepEqual(compareRuns({ base: pausing(10, 11), head: pausing(40, 41) }).differences, ['waitedMs']);
		assert.deepEqual(compareRuns({ base: pausing(0, 0, 0), head: pausing(6, 40, 50) }).differences, []);
	});

	it('takes a number of calls that varies by itself for no difference', () => {
		const calling = (...counts) =>
			counts.map((count) => run(Array.from({ length: count }, (_, index) => madeCall(`/${index}`, index * 100))));

		assert.deepEqual(compareRuns({ base: calling(2, 2, 3), head: calling(3, 3, 2) }).differences, []);
		assert.deepEqual(compareRuns({ base: calling(2, 2, 3), head: calling(4, 5, 4) }).differences, [
			'calls',
			'order',
		]);
	});

	it('takes an order that varies by itself for no difference, and still finds a call that only one commit makes', () => {
		const asking = (...orders) =>
			orders.map((paths) => run([...paths].map((path, index) => madeCall(`/${path}`, index * 100))));

		assert.deepEqual(
			compareRuns({ base: asking('ab', 'ab', 'ba'), head: asking('ba', 'ba', 'ab') }).differences,
			[],
		);
		assert.deepEqual(compareRuns({ base: asking('ab', 'ab'), head: asking('ba', 'ba') }).differences, ['order']);
		assert.deepEqual(compareRuns({ base: asking('ab', 'ba'), head: asking('cb', 'bc') }).differences, ['order']);
	});

	it('takes how long a synthetic answer takes for no difference', () => {
		const lasting = (...times) => times.map((ms) => run([madeCall('/a', 0, { end: ms })]));

		assert.deepEqual(compareRuns({ base: lasting(10, 11), head: lasting(900, 901) }).differences, []);
	});

	it('counts calls that are open together only when every run of one commit has more of them', () => {
		const starting = (...times) => times.map((ms) => run([madeCall('/a', 0), madeCall('/b', ms)]));

		assert.deepEqual(compareRuns({ base: starting(20, 20), head: starting(0, 0) }).differences, ['atOnce']);
		assert.deepEqual(compareRuns({ base: starting(20, 0), head: starting(0, 0) }).differences, []);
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

	it('finds a changed field beyond the part that is kept, next to an id that is new in every run', () => {
		const sends = (...calls) =>
			calls.map((whole) => run([madeCall('/a', 0, { sent: 'cut', whole, content: whole })]));
		const write = (id, days) => JSON.stringify({ id, days });

		assert.deepEqual(
			compareRuns({ base: sends(write(1, 7), write(2, 7)), head: sends(write(3, 8), write(4, 8)) }).differences,
			['sent'],
		);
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
