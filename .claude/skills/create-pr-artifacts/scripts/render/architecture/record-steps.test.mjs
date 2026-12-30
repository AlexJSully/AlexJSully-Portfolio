import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { STEPS, STEP_STYLE, renderMark } from './record-steps.mjs';

describe('renderMark', () => {
	it('draws a sign that differs for each thing that can happen, so that the colour is never alone', () => {
		const signs = Object.values(STEPS).map(([sign]) => sign);

		assert.equal(new Set(signs).size, signs.length);
		assert.match(renderMark('refused'), /class="sign sign--refused" aria-hidden="true">✕<\/i>/);
		assert.match(STEP_STYLE, /\.sign--refused\{color/);
	});

	it('says how often a record comes out only when that is more than once', () => {
		assert.match(renderMark('passed', 2), /●<sup>2<\/sup>/);
		assert.ok(!renderMark('passed').includes('<sup>'));
	});
});
