// Picks the colour of each group of tags, of diagrams and of highlighted code, from a project's design system where that
// has one, and otherwise a standard one.
import {
	READABLE,
	contrast,
	difference,
	hexOf,
	hueDifference,
	isDark,
	makeReadable,
	mix,
	parseColour,
	turnHue,
} from '../../lib/core/colour/colour.mjs';
import { TINTED } from './chip.mjs';

/**
 * The colours of a project that are no part of its page, each as `#rrggbb`.
 *
 * @typedef {object} GroupTokens
 * @property {Record<string, string>} named The colours whose names say `better`, `worse`, `new`,
 *     `changed`, `removed` or `attention`.
 * @property {string[]} palette Every other colour that is not grey.
 * @property {Record<string, string>} syntax The colours of highlighted code, by the kind of word.
 */

/** The surfaces of the standard page. */
export const SURFACES = {
	light: { page: '#f6f8fa', card: '#ffffff', inset: '#f6f8fa', fg: '#1f2328' },
	dark: { page: '#010409', card: '#0d1117', inset: '#151b23', fg: '#f0f6fc' },
};

/** The standard colour of each group. */
export const DEFAULTS = {
	light: {
		made: '#7a28c4',
		better: '#00666b',
		worse: '#c4001d',
		new: '#116329',
		changed: '#0757b5',
		removed: '#82071e',
		behaviour: '#b0127f',
		attention: '#ffd33d',
	},
	dark: {
		made: '#c3a0ff',
		better: '#3fd0d4',
		worse: '#ff5f56',
		new: '#56d364',
		changed: '#6cb0ff',
		removed: '#ffa198',
		behaviour: '#ff8fd8',
		attention: '#ffd33d',
	},
};

/** The standard colour of each kind of word in highlighted code. */
const SYNTAX = {
	light: {
		keyword: '#a62a4a',
		string: '#1a5a8a',
		number: '#7a4b00',
		comment: '#59636e',
		title: '#5f3dab',
		attribute: '#1b6b52',
		meta: '#5b5f00',
	},
	dark: {
		keyword: '#f29ba6',
		string: '#a5cdf0',
		number: '#e3bd86',
		comment: '#9198a1',
		title: '#cdb4f5',
		attribute: '#93d3b8',
		meta: '#cfd08a',
	},
};

/** The kinds of words in highlighted code. */
export const SYNTAX_KINDS = Object.keys(SYNTAX.light);

/** The most degrees between the hue of a project's colour without a telling name and that of the group that takes it. */
const NEAR_HUE = 24;

/** The least difference between the colours of two groups. It is what a reader sees between two tags side by side. */
export const LEAST_DIFFERENCE = 0.09;

/** How much of a colour is in the background behind text of that colour. */
const TINT = 0.14;

/** How much of a colour is behind a word that differs, the strongest first, down to that of its line. */
const MARKS = [0.36, 0.3, 0.24, 0.18, TINT];

/** The groups whose colour marks words. */
const MARKED = ['new', 'removed'];

/** How far a colour of highlighted code is moved to that of the text, so that code stays quieter than a tag. */
const QUIET = 0.15;

const DARK_INK = [31, 35, 40];
const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

/** How many steps a colour takes on its way to black or white. */
const STEPS = 20;

/** Returns the colour of text on a filled background that is easier to read there. */
const inkOn = (colour) => (contrast(DARK_INK, colour) >= contrast(WHITE, colour) ? DARK_INK : WHITE);

/** Returns the background of a tag, which has a little of the colour of its text. */
const tintOf = (card, colour) => mix(card, colour, TINT);

/** Returns the strongest background of a word that differs on which the text can be read. */
const markOf = (card, colour, fg) =>
	MARKS.map((part) => mix(card, colour, part).map(Math.round)).find((back) => contrast(fg, back) >= READABLE) ??
	tintOf(card, colour);

/** Returns a colour that can be read on some backgrounds and on the one that is made from it, or `null` without one. */
function readableOnTint(colour, backgrounds, card) {
	// The background changes with the text, so each step looks at the one that the text has by then.
	for (let step = 0; step <= STEPS; step += 1) {
		const found = makeReadable(mix(colour, isDark(card) ? WHITE : BLACK, step / STEPS), backgrounds);

		if (found && contrast(found, tintOf(card, found).map(Math.round)) >= READABLE) {
			return found;
		}
	}

	return null;
}

/** How far a standard colour moves to black or white, in order, where the project's own colours are too close to it. */
const SHADES = [0, 0.15, 0.3, 0.45];

/** How many degrees it turns, in order, where no shade of it is far enough from them. */
const TURNS = [8, -8, 16, -16, 24, -24, 32, -32];

/** Returns what a group can have in place of a colour of the project, the best first: red stays red as long as it can. */
const standardColours = (standard, towards) => [
	...SHADES.map((part) => mix(standard, towards, part)),
	...TURNS.map((degrees) => turnHue(standard, degrees)),
];

/** Returns the project's colours that a group could have, the best first. */
function ownColours(group, standard, { named, palette }) {
	const near = palette
		.map((value) => ({ colour: parseColour(value), apart: hueDifference(parseColour(value), standard) }))
		.filter(({ apart }) => apart <= NEAR_HUE)
		.sort((one, other) => one.apart - other.apart)
		.map(({ colour }) => colour);

	return named[group] ? [parseColour(named[group]), ...near] : near;
}

/**
 * Picks a colour for each group that stays apart from those of all others.
 *
 * @param {Record<string, string>} standards The standard colours of the theme.
 * @param {GroupTokens} tokens The colours of the project.
 * @param {(group: string, colour: import('../../lib/core/colour/colour.mjs').Colour) => import('../../lib/core/colour/colour.mjs').Colour | null} write
 *     Returns a colour as it can be read on the page.
 * @param {import('../../lib/core/colour/colour.mjs').Colour} towards Black or white, whichever can be read on the page.
 * @returns {{ picked: Record<string, import('../../lib/core/colour/colour.mjs').Colour>, own: string[] } | null} The colours, and the
 *     groups that have one of the project, or `null` when one of them finds none.
 */
function pickApart(standards, tokens, write, towards) {
	const picked = {};
	const own = [];
	const groups = Object.keys(standards);
	const isNamed = (group) => Boolean(tokens.named[group]);
	const firstApart = (group, colours) =>
		colours
			.map((colour) => write(group, colour))
			.find(
				(colour) =>
					colour && Object.values(picked).every((taken) => difference(colour, taken) >= LEAST_DIFFERENCE),
			);

	// A colour that the project gave a name to goes before one that only has the right hue.
	for (const group of [...groups.filter(isNamed), ...groups.filter((name) => !isNamed(name))]) {
		const standard = parseColour(standards[group]);
		const ownColour = firstApart(group, ownColours(group, standard, tokens));

		picked[group] = ownColour ?? firstApart(group, standardColours(standard, towards));

		if (!picked[group]) {
			return null;
		}

		if (ownColour) {
			own.push(group);
		}
	}

	return { picked, own };
}

/**
 * Picks the colours of the groups in one theme. A project's colour is taken only where it stays apart from those of all
 * other groups, so a group whose colour does not has the standard one.
 *
 * @param {{ page: string, card: string, inset: string, fg: string }} surfaces What the groups stand on, and the text.
 * @param {GroupTokens | null | undefined} tokens The colours of the project.
 * @returns {{ colours: Record<string, string>, own: string[] } | null} The value of each custom property, and the groups
 *     that have a colour of the project, or `null` when a colour cannot be read on these surfaces.
 */
export function pickGroupColours(surfaces, tokens) {
	const [page, card, inset, fg] = ['page', 'card', 'inset', 'fg'].map((name) => parseColour(surfaces[name]));
	const [theme, towards] = isDark(card) ? ['dark', WHITE] : ['light', BLACK];
	const none = { named: {}, palette: [], syntax: {} };
	const write = (group, colour) => {
		if (group !== 'attention') {
			return readableOnTint(colour, [page, card, inset], card);
		}

		return contrast(inkOn(colour), colour) >= READABLE ? colour : null;
	};
	const found =
		pickApart(DEFAULTS[theme], tokens ?? none, write, towards) ?? pickApart(DEFAULTS[theme], none, write, towards);

	if (!found) {
		return null;
	}

	const { picked, own } = found;
	const tints = Object.fromEntries(TINTED.map((group) => [group, tintOf(card, picked[group])]));
	const marks = MARKED.map((group) => [`${group}-mark`, markOf(card, picked[group], fg)]);
	const behindCode = [inset, card, tints.new, tints.removed, tints.changed, ...marks.map(([, back]) => back)];
	const syntax = SYNTAX_KINDS.map((kind) => {
		const colour = parseColour(tokens?.syntax[kind]) ?? parseColour(SYNTAX[theme][kind]);

		return [`syntax-${kind}`, makeReadable(mix(colour, fg, QUIET), behindCode) ?? fg];
	});
	const colours = {
		...Object.fromEntries(
			TINTED.flatMap((group) => [
				[group, picked[group]],
				[`${group}-bg`, tints[group]],
			]),
		),
		...Object.fromEntries(marks),
		attention: picked.attention,
		'on-attention': inkOn(picked.attention),
		...Object.fromEntries(syntax),
	};

	return {
		colours: Object.fromEntries(Object.entries(colours).map(([name, colour]) => [name, hexOf(colour)])),
		own,
	};
}

/**
 * Writes the custom properties of a light and a dark theme.
 *
 * @param {Record<string, string> | null} light The values in the light theme.
 * @param {Record<string, string> | null} dark The values in the dark theme.
 * @returns {string} Declarations of CSS, joined by semicolons.
 */
export function declare(light, dark) {
	return Object.keys(light ?? dark)
		.map(
			(name) => `--${name}:${light && dark ? `light-dark(${light[name]},${dark[name]})` : (light ?? dark)[name]}`,
		)
		.join(';');
}
