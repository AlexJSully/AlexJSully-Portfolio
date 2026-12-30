import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	READABLE,
	colourfulness,
	contrast,
	difference,
	hexOf,
	hueDifference,
	isDark,
	makeReadable,
	mix,
	parseColour,
	turnHue,
} from './colour.mjs';

describe('parseColour', () => {
	for (const [text, expected] of [
		['#0969da', '#0969da'],
		[' #FFF ', '#ffffff'],
		['#0969daff', '#0969da'],
		['white', '#ffffff'],
		['rgb(9, 105, 218)', '#0969da'],
		['rgb(9 105 218 / 100%)', '#0969da'],
		['rgba(9,105,218,1)', '#0969da'],
		['hsl(120 100% 25%)', '#008000'],
		['hsl(2.0944rad 100% 25%)', '#008000'],
		['hsl(133.3333grad 100% 25%)', '#008000'],
		['hsl(0.333333turn 100% 25%)', '#008000'],
		['222 47% 11%', '#0f1729'],
		['oklch(0.627955 0.257683 29.2339)', '#ff0000'],
		['oklch(100% 0 0)', '#ffffff'],
	]) {
		it(`reads ${text}`, () => assert.equal(hexOf(parseColour(text)), expected));
	}

	for (const text of [
		undefined,
		'',
		'red;}body{display:none',
		'url(https://example.com/a.png)',
		'#12',
		'rgb(1 2)',
		'rgb(1 2 3 / 0.2)',
		'#0969da20',
		'var(--x)',
		'1px 2% 3%',
		'rgb(a b c)',
	]) {
		it(`takes no colour from ${text}`, () => assert.equal(parseColour(text), null));
	}
});

describe('contrast, isDark and colourfulness', () => {
	it('compares colours as the accessibility guidelines do', () => {
		assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21);
		assert.equal(contrast([118, 118, 118], [255, 255, 255]).toFixed(2), '4.54');
		assert.deepEqual([isDark([20, 23, 27]), isDark([250, 250, 240])], [true, false]);
		assert.ok(colourfulness([19, 21, 24]) < 0.05);
		assert.deepEqual(mix([0, 0, 0], [100, 200, 50], 0.5), [50, 100, 25]);
	});
});

describe('makeReadable', () => {
	it('keeps a colour that can be read, and moves another one only as far as it needs', () => {
		const white = [[255, 255, 255]];
		const pale = makeReadable([244, 181, 85], white);

		assert.deepEqual(makeReadable([9, 105, 218], white), [9, 105, 218]);
		assert.ok(contrast(pale, white[0]) >= READABLE && contrast(pale, white[0]) < 6);
		assert.ok(colourfulness(pale) > 0.2);
	});

	it('moves a colour as far as another limit needs', () => {
		const white = [[255, 255, 255]];
		const [line, clear] = [3, 7].map((least) => contrast(makeReadable([209, 217, 224], white, least), white[0]));

		assert.ok(line >= 3 && line < READABLE, `${line}`);
		assert.ok(clear >= 7, `${clear}`);
	});

	it('returns nothing when no colour can be read on every background', () =>
		assert.equal(
			makeReadable(
				[128, 128, 128],
				[
					[0, 0, 0],
					[255, 255, 255],
				],
			),
			null,
		));
});

describe('the look of two colours beside each other', () => {
	it('tells how different they are', () => {
		assert.ok(Math.abs(difference([0, 0, 0], [255, 255, 255]) - 1) < 0.001);
		assert.equal(difference([9, 105, 218], [9, 105, 218]), 0);
	});

	it('turns a hue and keeps the rest', () => {
		const turned = turnHue([90, 110, 90], 30);

		assert.ok(Math.abs(hueDifference([90, 110, 90], turned) - 30) < 3);
		assert.ok(Math.abs(contrast(turned, [255, 255, 255]) - contrast([90, 110, 90], [255, 255, 255])) < 1);
		assert.ok(hueDifference([255, 0, 0], [250, 0, 20]) < 20);
	});
});
