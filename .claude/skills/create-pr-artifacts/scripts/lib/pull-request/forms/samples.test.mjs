import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Checker } from './checker.mjs';
import { checkSamples } from './samples.mjs';

/** Returns the problems of a diagram whose second box shows this data. */
function problemsOf(sample, shape = 'process') {
	const check = new Checker();

	checkSamples(
		check,
		{
			nodes: [
				{ id: 'a', shape },
				{ id: 'b', shape, sample },
			],
		},
		'it',
	);

	return check.problems;
}

describe('checkSamples', () => {
	it('takes a line that just fits, with wide characters or without, and a box without data', () => {
		for (const line of ['x'.repeat(36), '\u6f22'.repeat(18), '\u{20000}'.repeat(18)]) {
			assert.deepEqual(problemsOf([line]), []);
		}

		assert.deepEqual(problemsOf(undefined), []);
	});

	for (const [what, sample, expected, shape] of [
		[
			'two lines in one item',
			['first\nsecond'],
			'sample[0]: holds a line break: make each line an item of its own',
		],
		[
			'a tab, which the picture shows as one space',
			['first', '\tsecond'],
			'sample[1]: holds a tab: indent with spaces',
		],
		[
			'a line of wide characters that does not fit in its box',
			['\u6f22'.repeat(18), `id: ${'\u6f22'.repeat(17)}`],
			'sample[1]: takes the room of 38 characters, and the limit is 36, because a Chinese, Japanese or Korean character counts as two',
		],
		[
			'data in a decision, which has no room for it',
			['ok'],
			'sample: does not fit in a decision: show the data in the box before or after it',
			'decision',
		],
	]) {
		it(`refuses ${what}`, () => {
			assert.deepEqual(problemsOf(sample, shape), [`it.nodes[1].${expected}`]);
		});
	}

	it('refuses a line that is too long, and more lines than a box holds', () => {
		assert.match(problemsOf(['ok', 'x'.repeat(37)]).join(), /sample\[1\]: is 37 characters, and the limit is 36/);
		assert.match(problemsOf(Array(9).fill('x')).join(), /nodes\[1\]\.sample: /);
	});
});
