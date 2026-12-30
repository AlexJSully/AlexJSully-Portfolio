import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { markSamples, renderLines, shortenSample, signLine } from './sample.mjs';

describe('markSamples', () => {
	it('marks each line that the other version lacks, and counts a repeated line', () => {
		const [, lines] = markSamples(['id: 1', 'x'], ['id: 1', 'x', 'x']);

		assert.deepEqual(lines, [{ text: 'id: 1' }, { text: 'x' }, { text: 'x', change: 'added' }]);
		assert.deepEqual(lines.map(signLine), ['  id: 1', '  x', '+ x']);
	});

	it('marks a line that moved, and leaves the same lines unmarked on both sides', () => {
		const keptOf = (lines) => lines.filter(({ change }) => !change).map(({ text }) => text);

		for (const [before, after, kept] of [
			[['a', 'b'], ['b', 'a'], 1],
			[['a', 'b', 'c'], ['c', 'a', 'b'], 2],
			[['a', 'b', 'c', 'd'], ['b', 'a', 'd', 'c'], 2],
		]) {
			const [older, newer] = markSamples(before, after).map(keptOf);

			assert.equal(older.length, kept);
			assert.deepEqual(older, newer);
		}
	});

	it('matches a long text from its start and its end, without comparing every line with every other', () => {
		const long = (word) => Array.from({ length: 30_000 }, (_, index) => `${word} ${index}`);
		const [older, newer] = markSamples(['first', ...long('was'), 'last'], ['first', ...long('now'), 'last']);

		for (const lines of [older, newer]) {
			assert.deepEqual(
				lines.filter(({ change }) => !change).map(({ text }) => text),
				['first', 'last'],
			);
		}

		const [, added] = markSamples(long('x'), long('x').toSpliced(9, 0, 'new'));

		assert.deepEqual(
			added.filter(({ change }) => change),
			[{ text: 'new', change: 'added' }],
		);
	});
});

describe('renderLines', () => {
	it('writes each line with its sign, or with the same room where it has none', () => {
		assert.equal(
			renderLines([{ text: '  kept: <1>' }, { text: 'x', change: 'added' }]),
			'<pre class="sample" translate="no">    kept: &lt;1&gt;\n<span class="added">+ x</span></pre>',
		);
	});
});

describe('shortenSample', () => {
	const linesOf = (...texts) => texts.map((text) => ({ text }));

	it('keeps data that fits in a box as it is, and gives a box without data none', () => {
		const lines = [{ text: 'a' }, { text: 'c', change: 'added' }];

		assert.deepEqual(shortenSample(lines), lines);
		assert.deepEqual(shortenSample(), []);
	});

	it('shows the first lines of longer data, and says that more follows', () => {
		assert.deepEqual(shortenSample(linesOf(...'abcdefghi')), linesOf(...'abcdefg', '…'));
		assert.deepEqual(shortenSample(linesOf(...'abcdefgh')), linesOf(...'abcdefgh'));
	});

	it('cuts a line that is wider than a box', () => {
		assert.deepEqual(
			shortenSample(linesOf('x'.repeat(80), '\u6f22'.repeat(40))),
			linesOf(`${'x'.repeat(35)}…`, `${'\u6f22'.repeat(17)}…`),
		);
	});
});
