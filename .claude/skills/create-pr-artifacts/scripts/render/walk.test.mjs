import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainWalk } from './walk.mjs';

const box = (id) => ({ id, faces: [{ label: id.toUpperCase() }, { label: id.toUpperCase() }] });

const MERGED = {
	nodes: ['a', 'b', 'c'].map(box),
	edges: [
		{ from: 'a', to: 'b', faces: [{}, {}] },
		{ from: 'b', to: 'a', faces: [null, {}] },
		{ from: 'a', to: 'c', faces: [{ record: 'x' }, null] },
	],
};

const step = (from, to) => ({ title: 'Go', from, to, before: 'Waits.', after: 'Goes on.' });

describe('explainWalk', () => {
	it('goes along the arrow of each side, or against it where the side has none that way', () => {
		const [answer] = explainWalk([step('b', 'a')], MERGED);

		assert.deepEqual(answer.edges, { before: [{ index: 0, reversed: true }], after: [{ index: 1 }] });
		assert.deepEqual(answer.nodes, [1, 0]);
	});

	it('lights nothing on a side where the step does not happen', () => {
		assert.deepEqual(explainWalk([step('a', 'c')], MERGED)[0].edges, { before: [{ index: 2 }], after: [] });
	});

	it('says which step of the data belongs to it, counted from 0, or none', () => {
		const picks = explainWalk(
			[
				{ ...step('a', 'b'), dataStep: 2 },
				{ ...step('a', 'c'), dataStep: null },
			],
			MERGED,
		);

		assert.deepEqual(
			picks.map(({ follows }) => follows),
			[1, undefined],
		);
	});

	it('numbers each step, and says more about the arrows it uses', () => {
		const picks = explainWalk([step('a', 'b'), step('a', 'c')], MERGED, (_step, edges) =>
			edges.map(({ faces }) => faces[0].record ?? 'none').join(),
		);

		assert.match(picks[0].html, /Step 1 of 2<\/span> Go<\/h3><p class="muted">A → B<[\s\S]*none$/);
		assert.match(picks[1].html, /x$/);
		assert.equal(picks[1].title, 'Step 2 of 2: Go');
	});
});
