import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { markSample, renderSample, signLine } from './sample.mjs';

describe('markSample', () => {
	it('marks each line that the other version lacks, and counts a repeated line', () => {
		const lines = markSample({ sample: ['id: 1', 'x', 'x'] }, { sample: ['id: 1', 'x'] }, 'added');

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
			const older = keptOf(markSample({ sample: before }, { sample: after }, 'removed'));
			const newer = keptOf(markSample({ sample: after }, { sample: before }, 'added'));

			assert.equal(older.length, kept);
			assert.deepEqual(older, newer);
		}
	});

	it('marks nothing where the box is on one side only', () => {
		assert.deepEqual(markSample({ sample: ['x'] }, null, 'removed'), [{ text: 'x' }]);
	});
});

describe('renderSample', () => {
	it('shows a sample once when it is the same, and nothing for a box without one', () => {
		const same = { sample: ['  kept: <1>'] };

		assert.match(
			renderSample('Input', { faces: [same, same] }),
			/Same before and after<\/h4><pre class="sample"> {4}kept: &lt;1&gt;</,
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
