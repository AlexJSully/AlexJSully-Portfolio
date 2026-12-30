// Reads the colours of a design system that say something, such as success and error, and the rest of its palette.
import { BRAND_COLOUR, colourfulness, hexOf, parseColour } from '../core/colour/colour.mjs';

/** What stands around the part of a name that says something: where a colour is used, and which step of a scale it is. */
const BEFORE = '(?:(?:status|state|semantic|feedback|palette|fg|text|sys|ref|notification|alert)-)*';
const AFTER = '(?:-(?:main|fg|text|solid|strong|emphasis|[4-7]00))?';

const named = (words) => new RegExp(`^${BEFORE}(?:${words})${AFTER}$`);

/** The names that say what a colour stands for, by the group of tags that takes it. */
const NAMES = {
	better: [named('success|positive|ok')],
	worse: [named('error|danger|destructive|negative|critical')],
	new: [named('diff-(?:add(?:ed|ition)?|new|insert(?:ed)?)|added|addition|inserted')],
	removed: [named('diff-(?:removed?|deleted?|deletion)|removed|deleted|deletion')],
	changed: [named('diff-(?:changed?|modified)|modified|changed'), named('info|information|informative|notice')],
	attention: [named('warning|warn|caution|attention')],
};

/** The kinds of words that a theme of highlighted code names, by the kind on a page. */
const WORDS = {
	keyword: 'keyword',
	string: 'string|string-expression',
	number: 'number|constant|literal',
	comment: 'comment',
	title: 'function|title|entity|class',
	attribute: 'attribute|attr|property|parameter',
	meta: 'meta|tag|builtin|decorator',
};

const SYNTAX = Object.fromEntries(
	Object.entries(WORDS).map(([kind, words]) => [
		kind,
		new RegExp(`^(?:syntax|shiki|prism|hljs|sh|code|token)-(?:token-|syntax-)?(?:${words})$`),
	]),
);

/** Names of a colour that text of its group stands on, or that is on top of it. */
const NOT_ITSELF =
	/(?:^|-)(?:bg|background|foreground|contrast|on|border|ring|shadow|subtle|soft|light|muted|surface)(?:-|$)/;

/** The most colours kept of a palette. */
const MAX_PALETTE = 60;

/** A colour in a theme written as code, alone or as the main step of a scale: `success: { main: '#2e7d32' }`. */
const IN_THEME =
	/([A-Za-z][\w-]*)["']?\s*:\s*(?:\{[^{}]*?["']?\b(?:main|DEFAULT|500|600)["']?\s*:\s*)?["'`](#[\da-f]{3,8}|(?:rgb|hsl|oklch)a?\([^()]*\))["'`]/gi;

/** Returns a name without what design systems put before the part that says something. */
const plainName = (name) =>
	name
		.replace(/^--/, '')
		.replace(/([a-z\d])([A-Z])/g, '$1-$2')
		.toLowerCase()
		.replace(/^(?:md-sys-|bs-|mui-|chakra-|theme-)?(?:palette-|colou?rs?-|clr-|c-)*/, '')
		.replace(/-(?:colou?r|default|base)$/, '');

/**
 * Sorts the colours of a design system by what their names say.
 *
 * @param {[string, string][]} properties The name and the value of each, without a reference to another one.
 * @returns {import('../../render/colours/group-colours.mjs').GroupTokens | null} The colours, or `null` when there are none.
 */
export function sortGroupTokens(properties) {
	const colours = properties
		.map(([name, value]) => ({ name: plainName(name), colour: parseColour(value) }))
		.filter(({ name, colour }) => colour && !NOT_ITSELF.test(name));
	const pick = (pattern) => {
		const found = colours
			.filter(({ name }) => pattern.test(name))
			// The shortest name is the colour itself, and a longer one is a step of its scale.
			.sort((one, other) => one.name.length - other.name.length)
			.find(({ colour }) => colourfulness(colour) >= BRAND_COLOUR);

		return found && hexOf(found.colour);
	};
	const keep = (entries) => Object.fromEntries(entries.filter(([, colour]) => colour));
	const names = keep(Object.entries(NAMES).map(([group, patterns]) => [group, patterns.map(pick).find(Boolean)]));
	const syntax = keep(
		Object.entries(SYNTAX).map(([kind, pattern]) => {
			const found = colours.find(({ name }) => pattern.test(name));

			return [kind, found && hexOf(found.colour)];
		}),
	);
	const taken = new Set(Object.values(names));
	const palette = [
		...new Set(
			colours
				.filter(
					({ name, colour }) =>
						colourfulness(colour) >= BRAND_COLOUR && !Object.values(SYNTAX).some((each) => each.test(name)),
				)
				.map(({ colour }) => hexOf(colour)),
		),
	].filter((colour) => !taken.has(colour));

	return taken.size + palette.length + Object.keys(syntax).length > 0
		? { named: names, palette: palette.slice(0, MAX_PALETTE), syntax }
		: null;
}

/**
 * Returns code without its comments. The two slashes of an address start none.
 *
 * @param {string} text The code, such as that of a theme or of a style sheet.
 * @returns {string} The rest of it.
 */
export const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s,;{}])\/\/.*$/gm, '$1');

/**
 * Reads the colours of a theme that is written as code, such as that of a component library. The file is text here and
 * never runs.
 *
 * @param {string[]} files Text of the files.
 * @returns {[string, string][]} The name and the value of each colour.
 */
export const readThemeFiles = (files) =>
	files.flatMap((text) => [...withoutComments(text).matchAll(IN_THEME)].map(([, name, value]) => [name, value]));
