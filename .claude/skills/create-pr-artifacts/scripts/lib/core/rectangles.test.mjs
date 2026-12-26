import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { around, byCorner } from './rectangles.mjs';

describe('around', () => {
	it('reaches from the first edge to the last on both axes, whichever rectangle has them', () => {
		const wide = { x: -5, y: 10, width: 100, height: 5 };
		const tall = { x: 20, y: -30, width: 10, height: 90 };

		assert.deepEqual(around([wide, tall]), { x: -5, y: -30, width: 100, height: 90 });
		assert.deepEqual(around([wide]), wide);
	});
});

describe('byCorner', () => {
	it('moves the position from the middle to the upper left corner', () => {
		assert.deepEqual(byCorner({ x: 50, y: 50, width: 40, height: 20 }), { x: 30, y: 40, width: 40, height: 20 });
	});
});
