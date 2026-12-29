import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { average, framesOf, nameAreaOf, placeInBoundaries } from './boundaries.mjs';

const OPTIONS = { extent: () => 40, gap: 10, isDown: true };
const cell = (id, layer, order, group) => ({ id, layer, order, node: { faces: [null, { group }] } });
const graphOf = (...cells) => ({ cells: new Map(cells.map((entry) => [entry.id, entry])), routes: [] });

describe('average', () => {
	it('is nothing for an empty or missing list', () => {
		assert.equal(average([1, 2, 6]), 3);
		assert.equal(average([]), undefined);
		assert.equal(average(undefined), undefined);
	});
});

describe('placeInBoundaries', () => {
	it('leaves a diagram without boundaries alone', () => {
		const graph = graphOf(cell('a', 0, 0), cell('b', 0, 1));

		assert.equal(placeInBoundaries(graph, OPTIONS), false);
		assert.equal(graph.cells.get('a').across, undefined);
	});

	it('keeps a box out of a boundary that spans its layer, though the boundary has no box there', () => {
		const graph = graphOf(cell('a', 0, 0, 'net'), cell('b', 2, 0, 'net'), cell('between', 1, 1));

		assert.equal(placeInBoundaries(graph, OPTIONS), true);

		const [a, b, between] = ['a', 'b', 'between'].map((id) => graph.cells.get(id).across);

		assert.ok(between - Math.max(a, b) >= 50, 'the box is inside the boundary');
	});

	it('keeps an arrow between two boxes of a boundary inside it', () => {
		const graph = graphOf(cell('a', 0, 0, 'net'), { id: 'lane', layer: 1, order: 0 }, cell('b', 2, 0, 'net'));

		graph.routes = [{ route: ['a', 'lane', 'b'] }];
		placeInBoundaries(graph, OPTIONS);

		assert.equal(graph.cells.get('lane').group, 'net');
	});
});

describe('framesOf', () => {
	it('surrounds the boxes with room for a name above them', () => {
		const frame = framesOf([
			{ group: 'net', x: 50, y: 50, width: 40, height: 20 },
			{ group: 'net', x: 150, y: 90, width: 40, height: 20 },
			{ x: 500, y: 500, width: 40, height: 20 },
		]);

		assert.deepEqual([...frame], [['net', { x: 16, y: 8, width: 168, height: 106 }]]);
	});
});

describe('nameAreaOf', () => {
	it('is above the boxes in the frame, and as wide as the name', () => {
		const [[, frame]] = framesOf([{ group: 'net', x: 100, y: 100, width: 178, height: 40 }]);
		const [short, long] = ['Net', 'x'.repeat(28)].map((label) => nameAreaOf(frame, label));

		for (const { x, y, width, height } of [short, long]) {
			assert.ok(x - width / 2 > frame.x && x + width / 2 < frame.x + frame.width);
			assert.ok(y - height / 2 > frame.y && y + height / 2 < 80);
		}

		assert.ok(long.width > short.width * 3);
		assert.equal(nameAreaOf({ ...frame, width: 90 }, 'x'.repeat(28)).width, 70);
	});
});
