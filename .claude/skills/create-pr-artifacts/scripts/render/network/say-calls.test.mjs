import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeCalls, listFigures, sayEnd } from './say-calls.mjs';

const NONE = { calls: 1, retries: 0, again: 0, failed: 0, atOnce: 1, waitedMs: 0 };
const compared = (base, head, differences, changes = ['same']) => ({
	base: { figures: { ...NONE, ...base }, calls: [{}] },
	head: {
		figures: { ...NONE, ...head },
		calls: changes.map(() => ({})),
		marks: changes.map((change) => ({ change })),
	},
	differences,
});

describe('describeCalls', () => {
	it('names at most three differences, the number of calls first', () =>
		assert.equal(
			describeCalls(
				compared({ failed: 1 }, { calls: 3, retries: 2, failed: 2, waitedMs: 300 }, [
					'failed',
					'waitedMs',
					'retries',
					'calls',
				]),
			),
			'3 calls instead of 1; 2 retries after a failure, and none before; a pause of 300 ms before retries',
		));

	it('says when the pause before retries is another, or gone', () => {
		const paused = (before, after) =>
			describeCalls(compared({ waitedMs: before }, { waitedMs: after }, ['waitedMs']));

		assert.equal(paused(100, 200), 'a pause of 200 ms before retries, was 100 ms');
		assert.equal(paused(100, 0), 'no pause before retries, was 100 ms');
	});

	it('says when nothing is called any more, or nothing was', () => {
		assert.equal(describeCalls(compared({ calls: 2 }, { calls: 0 }, ['calls'])), 'no call at all instead of 2');
		assert.equal(describeCalls(compared({ calls: 0 }, {}, ['calls'])), '1 call instead of none');
	});

	it('tells another order from other addresses or methods, and from no difference', () => {
		assert.equal(describeCalls(compared({}, {}, ['order'], ['moved', 'same'])), 'the same calls in another order');
		assert.equal(describeCalls(compared({}, {}, ['order'], ['only'])), '1 call, to another method or address');
		assert.equal(
			describeCalls(compared({}, { calls: 2 }, ['order'], ['only', 'only'])),
			'2 calls, to other methods or addresses',
		);
		assert.equal(
			describeCalls(compared({}, { calls: 3 }, ['order'], ['same', 'only', 'same'])),
			'1 of 3 calls to another method or address',
		);
		assert.equal(describeCalls(compared({}, {}, [])), 'the same call on both commits');
	});
});

describe('sayEnd', () => {
	it('tells an answer, a refusal, a failure and no answer apart in words', () => {
		const end = (status, isFailed, ended = 'answered') => sayEnd({ status, isFailed, ended }).text;

		assert.deepEqual(
			[end(200, false), end(404, false), end(503, true), end(0, true, 'dropped'), end(0, true, 'left')],
			['200', '404 refused', '503 failed', 'no answer', 'given up'],
		);
	});
});

describe('listFigures', () => {
	it('sets the figures that differ apart', () => {
		const differing = listFigures(compared({}, { waitedMs: 1500 }, ['waitedMs'])).filter(({ differs }) => differs);

		assert.deepEqual(differing, [
			{
				name: 'Pause before retries',
				before: 'none',
				after: '1.50 s',
				said: ['no pause before retries', 'a pause of 1.50 s before retries'],
				differs: true,
			},
		]);
	});

	it('names no time but the pause that the code itself makes', () => {
		const figures = listFigures(compared({}, { waitedMs: 1500 }, []));

		assert.deepEqual(
			figures.filter(({ after }) => /\d m?s$/.test(after)).map(({ name }) => name),
			['Pause before retries'],
		);
	});
});
