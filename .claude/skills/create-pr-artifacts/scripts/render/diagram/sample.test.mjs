import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { markSamples, renderLines, shortenSamples, signLine } from './sample.mjs';

describe('markSamples', () => {
	it('keeps the marks of lines that carry them already', () => {
		const marks = [{ text: '✕ Refused', is: 'refused' }];

		assert.deepEqual(markSamples([{ marks: [{ text: 'total: 1' }] }, { marks }]), [[{ text: 'total: 1' }], marks]);
		assert.deepEqual(markSamples([null, { marks }]), [[], marks]);
	});

	it('marks each line that the other version lacks, and counts a repeated line', () => {
		const [, lines] = markSamples([{ sample: ['id: 1', 'x'] }, { sample: ['id: 1', 'x', 'x'] }]);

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
			const [older, newer] = markSamples([{ sample: before }, { sample: after }]).map(keptOf);

			assert.equal(older.length, kept);
			assert.deepEqual(older, newer);
		}
	});

	it('matches a long text from its start and its end, without comparing every line with every other', () => {
		const long = (word) => Array.from({ length: 30_000 }, (_, index) => `${word} ${index}`);
		const [older, newer] = markSamples([
			{ sample: ['first', ...long('was'), 'last'] },
			{ sample: ['first', ...long('now'), 'last'] },
		]);

		for (const lines of [older, newer]) {
			assert.deepEqual(
				lines.filter(({ change }) => !change).map(({ text }) => text),
				['first', 'last'],
			);
		}

		const [, added] = markSamples([{ sample: long('x') }, { sample: long('x').toSpliced(9, 0, 'new') }]);

		assert.deepEqual(
			added.filter(({ change }) => change),
			[{ text: 'new', change: 'added' }],
		);
	});

	it('marks nothing where the box is on one side only', () => {
		assert.deepEqual(markSamples([{ sample: ['x'] }, null]), [[{ text: 'x' }], []]);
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

describe('shortenSamples', () => {
	const record = (changed) => ['{', ...Array.from({ length: 18 }, (_, index) => `  "f${index}": 1,`), changed, '}'];
	const textsOf = (lines) => lines.map(({ text }) => text);

	it('keeps data that fits in a box as it is', () => {
		const faces = [{ sample: ['a', 'b'] }, { sample: ['a', 'c'] }];

		assert.deepEqual(shortenSamples(faces), markSamples(faces));
	});

	it('shows the lines around the first one that differs', () => {
		const [before, after] = shortenSamples([{ sample: record('  "x": 1') }, { sample: record('  "x": 2') }]);

		assert.equal(after.length, 8);
		assert.equal(after[0].text, '…');
		assert.deepEqual(after.at(-2), { text: '  "x": 2', change: 'added' });
		assert.deepEqual(before.at(-2), { text: '  "x": 1', change: 'removed' });
	});

	it('starts at the top where nothing differs, and says that more follows', () => {
		const [lines] = shortenSamples([{ sample: record('  "x": 1') }]);

		assert.deepEqual([lines[0].text, lines.at(-1).text, lines.length], ['{', '…', 8]);
	});

	it('cuts a line that is wider than a box', () => {
		const [lines] = shortenSamples([{ sample: ['x'.repeat(80), '\u6f22'.repeat(40)] }]);

		assert.deepEqual(textsOf(lines), [`${'x'.repeat(35)}…`, `${'\u6f22'.repeat(17)}…`]);
	});
});
