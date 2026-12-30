import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contrast, difference, parseColour } from '../../lib/core/colour/colour.mjs';
import { TINTED } from './chip.mjs';
import { PAIRS, STANDARD_PROPERTIES, VISIBLE, fillPalette, standardPalette, tooFaint } from './palette.mjs';

const colours = (values) =>
	Object.fromEntries(Object.entries(values).map(([name, value]) => [name, parseColour(value)]));
const START = {
	page: '#ffffff',
	card: '#ffffff',
	inset: '#f2f2f2',
	'accent-bg': '#e0ecff',
	line: '#eeeeee',
	fg: '#777777',
	muted: '#cccccc',
	accent: '#ffee00',
};
const ratio = (palette, one, other) => contrast(parseColour(palette[one]), parseColour(palette[other]));

describe('fillPalette', () => {
	it('makes every text and every edge of a control visible, also from colours that are too faint', () => {
		const palette = fillPalette(colours(START));

		assert.deepEqual(tooFaint(palette), []);
		assert.equal(palette.line, '#eeeeee');
		assert.ok(ratio(palette, 'edge', 'inset') >= VISIBLE);
	});

	it('gives small grey text more than it must have, where the page allows it', () => {
		for (const palette of [standardPalette('light'), standardPalette('dark'), fillPalette(colours(START))]) {
			assert.ok(ratio(palette, 'muted', 'card') >= 7);
		}
	});

	it('keeps a figure before the change apart from one after it, also where the lines of a project are black', () => {
		const project = (values) => fillPalette(colours({ ...START, ...values }));
		const looks = [
			[standardPalette('light'), 0.3],
			[standardPalette('dark'), 0.3],
			[project({ fg: '#111111', line: '#000000' }), 0.3],
			[project({ fg: '#777777' }), 0.15],
		];

		for (const [palette, least] of looks) {
			const apart = (name) => difference(parseColour(palette.older), parseColour(palette[name]));

			assert.ok(apart('fg') >= least, `the text is ${apart('fg')} from ${palette.older}`);
			assert.ok(apart('better') >= 0.15);
			assert.ok(apart('worse') >= 0.15);
		}
	});

	it('judges a colour on the whole numbers in which its background is written', () =>
		assert.ok(
			fillPalette({
				...colours({ ...START, fg: '#666666', accent: '#ff9ecb' }),
				inset: [247.35, 247.35, 247.35],
				'accent-bg': [255, 241.42, 247.72],
			}),
		));

	it('finds no colours for a page on which nothing can be read', () =>
		assert.equal(fillPalette(colours({ ...START, page: '#757575', card: '#8a8a8a', inset: '#808080' })), null));
});

describe('tooFaint', () => {
	it('names each pair under its limit', () => {
		const palette = { ...standardPalette('light'), 'on-attention': '#ffffff', edge: '#d1d9e0' };
		const found = tooFaint(palette);

		assert.deepEqual(
			[...new Set(found.map(({ ink, least }) => `${ink} ${least}`))],
			['on-attention 4.5', 'edge 3'],
		);
	});

	it('knows every colour of a palette', () => {
		const known = new Set(PAIRS.flatMap(({ inks, on }) => [...inks, ...on]));

		// A line only sets things apart that a reader tells apart without it.
		assert.deepEqual(
			Object.keys(standardPalette('dark')).filter((name) => !known.has(name)),
			['line'],
		);
	});
});

describe('STANDARD_PROPERTIES', () => {
	it('sets every colour for a light and a dark page', () => {
		assert.match(STANDARD_PROPERTIES, /--made:light-dark\(#[\da-f]{6},#[\da-f]{6}\)/);
		TINTED.forEach((group) => assert.ok(STANDARD_PROPERTIES.includes(`--${group}-bg:`)));
	});
});
