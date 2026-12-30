import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SHAPES } from '../../lib/pull-request/shapes.mjs';
import { framesOf } from './boundaries.mjs';
import { sizeOfBox } from './box.mjs';
import { layOut } from './layout.mjs';

const node = (id, changes) => ({ id, faces: [{ id, label: id, shape: 'process', kind: 'context', ...changes }] });
const arrow = (from, to) => ({ from, to });

/** Returns the edges of a box or a frame. `frame` starts at its corner, and a box is placed by its middle. */
const edgesOf = ({ x, y, width, height }, isFrame = false) => {
	const [left, top] = isFrame ? [x, y] : [x - width / 2, y - height / 2];

	return { left, top, right: left + width, bottom: top + height };
};
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Lays out a graph and returns its boxes. */
function place(nodes, edges, direction) {
	const { cells } = layOut(nodes, edges, { direction, labelled: true, sizeOf: sizeOfBox });

	return [...cells.values()].filter((cell) => cell.node);
}

const MIXED = Object.keys(SHAPES).map((shape, index) =>
	node(shape, {
		shape,
		...(index % 3 === 0 && shape !== 'decision' ? { marks: Array(3).fill({ text: 'a: 1' }) } : {}),
	}),
);
const FAN = MIXED.slice(1).map(({ id }, index) => arrow(MIXED[Math.floor(index / 3)].id, id));

const GROUPED = [
	node('page', { group: 'app' }),
	node('api', { group: 'app' }),
	node('store', { group: 'data', shape: 'database' }),
	node('cache', { group: 'data', shape: 'disk' }),
	node('mail', { shape: 'cloud' }),
	node('log'),
];
const CROSSED = [
	arrow('page', 'api'),
	arrow('page', 'mail'),
	arrow('api', 'store'),
	arrow('api', 'log'),
	arrow('mail', 'cache'),
	arrow('page', 'cache'),
];

for (const direction of ['right', 'down']) {
	describe(`layOut to the ${direction}`, () => {
		it('lets no two boxes of any shape and size overlap', () => {
			const boxes = place(MIXED, FAN, direction).map((box) => edgesOf(box));

			boxes.forEach((box, index) =>
				boxes.slice(index + 1).forEach((other) => assert.ok(!overlap(box, other), 'two boxes overlap')),
			);
		});

		it('keeps each boundary around its own boxes and apart from all else', () => {
			const boxes = place(GROUPED, CROSSED, direction);
			const frames = [...framesOf(boxes)].map(([id, frame]) => [id, edgesOf(frame, true)]);

			assert.equal(frames.length, 2);
			assert.ok(!overlap(frames[0][1], frames[1][1]), 'the boundaries overlap');

			for (const [id, frame] of frames) {
				const inside = boxes.filter((box) => overlap(frame, edgesOf(box))).map((box) => box.id);
				const members = GROUPED.filter(({ faces }) => faces[0].group === id).map((member) => member.id);

				assert.deepEqual(inside.sort(), members.sort());
			}
		});
	});
}

describe('layOut', () => {
	it('says how thick the layer of each cell is, which is as thick as its largest box', () => {
		const tall = node('b', { marks: Array(8).fill({ text: 'id: 1' }) });
		const { cells } = layOut(
			[node('a'), tall, node('c'), node('d')],
			[arrow('a', 'b'), arrow('a', 'c'), arrow('b', 'd'), arrow('a', 'd')],
			{ direction: 'down', labelled: false, sizeOf: sizeOfBox },
		);
		const [a, b] = ['a', 'b'].map((id) => cells.get(id));
		const beside = [...cells.values()].filter(({ layer }) => layer === b.layer);

		assert.equal(a.thickness, a.height);
		assert.equal(beside.length, 3);
		assert.ok(beside.every(({ thickness }) => thickness === b.height));
	});

	it('puts the layers of a cycle in one direction, and says which arrow was turned', () => {
		const { cells, routes } = layOut([node('a'), node('b')], [arrow('a', 'b'), arrow('b', 'a')], {
			labelled: false,
			sizeOf: sizeOfBox,
		});

		assert.ok(cells.get('a').x < cells.get('b').x);
		assert.deepEqual(
			routes.map(({ turned }) => Boolean(turned)),
			[false, true],
		);
	});
});
