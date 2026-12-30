// Computes the colours of text, controls and lines from the few that a page starts with, and checks every one of them
// against what it stands on. The limits are those of WCAG 2.2, level AA.
import { READABLE, contrast, hexOf, makeReadable, mix, parseColour } from '../../lib/core/colour/colour.mjs';
import { TINTED } from './chip.mjs';
import { SURFACES, SYNTAX_KINDS, declare, pickGroupColours } from './group-colours.mjs';

/** @typedef {import('../../lib/core/colour/colour.mjs').Colour} Colour */

/** The least contrast of the edge of a control, and of a line or a mark that carries meaning (WCAG 1.4.11). */
export const VISIBLE = 3;

/** The contrast that text has wherever a colour allows it (WCAG 1.4.6, level AAA), because much of a page is small. */
const CLEAR = 7;

/** How far the colour of a figure before the change is from the card to the text, which keeps it apart from both. */
const OLDER = 0.45;

/** The backgrounds of a page without the tinted ones. */
const PLAIN = ['page', 'card', 'inset', 'accent-bg'];

/** The tinted backgrounds that hold more than the tag of their own group. */
const TINTS = ['new-bg', 'changed-bg', 'removed-bg'];

/** The backgrounds of words that differ, which hold code alone. */
const MARKS = ['new-mark', 'removed-mark'];

/**
 * What stands on what in a page, and the least contrast between them.
 *
 * @type {{ inks: string[], on: string[], least: number }[]}
 */
export const PAIRS = [
	{ inks: ['fg', 'muted', 'accent', 'quiet'], on: [...PLAIN, ...TINTS], least: READABLE },
	{ inks: TINTED, on: ['page', 'card', 'inset'], least: READABLE },
	...TINTED.map((group) => ({ inks: [group], on: [`${group}-bg`], least: READABLE })),
	{
		inks: SYNTAX_KINDS.map((kind) => `syntax-${kind}`),
		on: ['card', 'inset', ...TINTS, ...MARKS],
		least: READABLE,
	},
	{ inks: ['fg'], on: MARKS, least: READABLE },
	{ inks: ['card', 'on-accent'], on: ['accent'], least: READABLE },
	{ inks: ['on-attention'], on: ['attention'], least: READABLE },
	{ inks: ['edge', 'older'], on: PLAIN, least: VISIBLE },
];

/**
 * Finds what cannot be seen well enough in a palette.
 *
 * @param {Record<string, string>} palette The value of each custom property, as `#rrggbb`.
 * @returns {{ ink: string, on: string, contrast: number, least: number }[]} Each pair under its limit.
 */
export const tooFaint = (palette) =>
	PAIRS.flatMap(({ inks, on: backgrounds, least }) =>
		inks.flatMap((ink) =>
			backgrounds.map((on) => ({
				ink,
				on,
				contrast: contrast(parseColour(palette[ink]), parseColour(palette[on])),
				least,
			})),
		),
	).filter((pair) => pair.contrast < pair.least);

/**
 * Computes every colour of a page.
 *
 * @param {Record<'page' | 'card' | 'inset' | 'accent-bg' | 'line' | 'fg' | 'muted' | 'accent', Colour>} colours The colours
 *     to start with. Those of text are moved towards black or white until they can be read.
 * @param {import('./group-colours.mjs').GroupTokens | null} [tokens] The colours with which a project tells things apart.
 * @returns {Record<string, string> | null} The value of each custom property, or `null` when something on the page would
 *     be too faint.
 */
export function fillPalette({ fg: text, muted, accent, ...rest }, tokens = null) {
	// A page is written in whole numbers, so those are what everything has to be seen on.
	const plain = PLAIN.map((name) => rest[name].map(Math.round));
	const write = (colour, on) => makeReadable(colour, on, CLEAR) ?? makeReadable(colour, on);
	const fg = write(text, plain);
	const groups =
		fg &&
		pickGroupColours(
			Object.fromEntries(
				Object.entries({ page: rest.page, card: rest.card, inset: rest.inset, fg }).map(([name, colour]) => [
					name,
					hexOf(colour),
				]),
			),
			tokens,
		);

	if (!groups) {
		return null;
	}

	const behind = [...plain, ...TINTS.map((name) => parseColour(groups.colours[name]))];
	const clear = write(muted, plain);
	const edge = makeReadable(rest.line, plain, VISIBLE);
	const inks = {
		fg,
		muted: clear && makeReadable(clear, behind),
		accent: makeReadable(accent, behind),
		edge,
		older: fg && makeReadable(mix(rest.card, fg, OLDER), plain, VISIBLE),
		quiet: edge && makeReadable(edge, behind),
	};

	if (Object.values(inks).includes(null)) {
		return null;
	}

	const [white, black] = [255, 0].map((channel) => [channel, channel, channel]);
	const onAccent = contrast(white, inks.accent) >= contrast(black, inks.accent) ? white : black;
	const palette = {
		...Object.fromEntries(
			Object.entries({ ...rest, ...inks, 'on-accent': onAccent }).map(([name, colour]) => [name, hexOf(colour)]),
		),
		...groups.colours,
	};

	return tooFaint(palette).length === 0 ? palette : null;
}

/** The colours that the standard page starts with. */
const STANDARD = {
	light: { ...SURFACES.light, 'accent-bg': '#ddf4ff', line: '#d1d9e0', muted: '#59636e', accent: '#0969da' },
	dark: { ...SURFACES.dark, 'accent-bg': '#142a48', line: '#3d444d', muted: '#9198a1', accent: '#58a6ff' },
};

/**
 * Computes the colours of the standard page.
 *
 * @param {'light' | 'dark'} theme The theme.
 * @param {import('./group-colours.mjs').GroupTokens | null} [tokens] The colours with which a project tells things apart.
 * @returns {Record<string, string> | null} The value of each custom property.
 */
export const standardPalette = (theme, tokens = null) =>
	fillPalette(
		Object.fromEntries(Object.entries(STANDARD[theme]).map(([name, value]) => [name, parseColour(value)])),
		tokens,
	);

/** The custom properties of the standard page. */
export const STANDARD_PROPERTIES = declare(standardPalette('light'), standardPalette('dark'));
