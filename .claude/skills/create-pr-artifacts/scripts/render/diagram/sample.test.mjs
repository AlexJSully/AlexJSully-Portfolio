import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { markSamples, renderSample, shortenSamples, signLine } from './sample.mjs';

describe('markSamples', () => {
	it('marks no words that stand where a box holds no data', () => {
		const faces = [{ sample: ['total: 1'] }, { sample: ['✕ Refused'], isEmpty: true }];

		assert.deepEqual(markSamples(faces), [[{ text: 'total: 1', change: 'removed' }], [{ text: '✕ Refused' }]]);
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

describe('renderSample', () => {
	it('shows a sample once when it is the same, and nothing for a box without one', () => {
		const same = { sample: ['  kept: <1>'] };

		assert.match(
			renderSample('Input', { faces: [same, same] }),
			/Same before and after<\/h4><pre class="sample" translate="no"> {4}kept: &lt;1&gt;</,
		);
		assert.equal(renderSample('Input', { faces: [{}, null] }), '');
	});

	it('says where there was no data', () => {
		assert.match(
			renderSample('Input', { faces: [{}, { sample: ['x'] }] }),
			/Before<\/h4><p class="muted">Nothing\.[\s\S]*After<\/h4>[\s\S]*<span class="added">\+ x</,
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
