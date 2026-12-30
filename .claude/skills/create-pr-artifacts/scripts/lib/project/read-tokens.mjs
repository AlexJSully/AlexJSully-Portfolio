// Reads the colours, the corner radius and the font of a design system from the custom properties of its style sheets.
import {
	BRAND_COLOUR,
	LEAST_PAIR,
	colourfulness,
	contrast,
	hexOf,
	isDark,
	parseColour,
} from '../core/colour/colour.mjs';
import { readThemeFiles, sortGroupTokens } from './read-group-tokens.mjs';

/** The names that design systems give each role, the most telling first, without the prefixes and endings of {@link plainName}. */
const ROLES = {
	page: [
		'background',
		'bg',
		'page',
		'ground',
		'canvas',
		'body-bg',
		'body-background',
		'bg-page',
		'page-bg',
		'app-bg',
		'bg-primary',
		'background-primary',
		'bg-body',
	],
	card: [
		'card',
		'surface',
		'panel',
		'card-bg',
		'bg-card',
		'surface-card',
		'bg-surface',
		'paper',
		'surface-1',
		'bg-secondary',
		'background-secondary',
		'bg-elevated',
		'popover',
	],
	fg: [
		'foreground',
		'fg',
		'text',
		'ink',
		'text-primary',
		'body',
		'text-body',
		'body-text',
		'on-background',
		'on-surface',
		'fg-primary',
		'text-main',
		'content',
	],
	muted: [
		'muted-foreground',
		'text-muted',
		'text-secondary',
		'ink-muted',
		'ink-soft',
		'ink-dim',
		'fg-muted',
		'text-dim',
		'secondary-text',
		'on-surface-variant',
		'muted',
	],
	accent: [
		'primary',
		'accent',
		'brand',
		'link',
		'brand-primary',
		'accent-primary',
		'primary-600',
		'primary-500',
		'brand-600',
		'brand-500',
		'action',
		'highlight',
	],
	line: ['border', 'line', 'divider', 'outline', 'stroke', 'border-default', 'hairline'],
	radius: ['radius', 'radius-card', 'card-radius', 'border-radius', 'radius-md', 'radius-lg', 'rounded'],
	font: [
		'font',
		'font-sans',
		'font-family',
		'font-body',
		'body-font',
		'font-ui',
		'font-family-base',
		'font-base',
		'font-family-sans',
	],
};

/** Roles without which a design system is not known well enough to copy. */
const NEEDED = ['page', 'fg', 'accent'];

/** How deep one custom property may refer to others. */
const MOST_REFERENCES = 8;

/** A selector of the whole page, alone or in one of its two themes. A theme of any other name is one among several. */
const WHOLE_PAGE =
	/^(?::root|html|body|:host|@theme\b[\w ]*)?(?:\[(?:data-[\w-]+|class)[~*]?=["']?(dark|light)["']?\]|\.(?:theme-)?(dark|light)(?:-theme|-mode)?)?$/;

const SCHEME_QUERY = /^@media\s*\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/;

/** Returns every block of a style sheet, with the selectors and rules around it. */
function blocksOf(css) {
	const text = css
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, (quoted) => quoted.replace(/[{};]/g, ' '));
	const blocks = [];
	const open = [{ name: '', body: '' }];

	for (const [, before, mark] of text.matchAll(/([^{};]*)([{};]|$)/g)) {
		if (mark === '{') {
			open.push({ name: before.trim().replace(/\s+/g, ' '), body: '' });
		} else {
			open.at(-1).body += `${before};`;
		}

		if (mark === '}' && open.length > 1) {
			const { body } = open.at(-1);

			blocks.push({ path: open.slice(1).map(({ name }) => name), body });
			open.pop();
		}
	}

	return blocks;
}

/** Returns the theme that a block sets for the whole page, `default` for every theme, or `null` for any other block. */
function schemeOf(path) {
	const around = path.slice(0, -1).filter((name) => !name.startsWith('@layer'));
	const queries = around.map((name) => SCHEME_QUERY.exec(name)?.[1]);

	if (queries.some((query) => !query)) {
		return null;
	}

	for (const part of path.at(-1).split(',')) {
		const selector = part.trim().replace(/:not\([^)]*\)/g, '');
		const match = selector ? WHOLE_PAGE.exec(selector) : null;

		if (match) {
			return match[1] ?? match[2] ?? queries[0] ?? 'default';
		}
	}

	return null;
}

/** Returns the custom properties that style sheets set for the whole page in each theme, and those they disagree on. */
function propertiesOf(sheets) {
	const found = { default: {}, light: {}, dark: {} };
	const disputed = new Set();

	for (const css of sheets) {
		const own = { default: {}, light: {}, dark: {} };

		for (const { path, body } of blocksOf(css)) {
			const scheme = schemeOf(path);

			for (const [, name, value] of scheme ? body.matchAll(/(?:^|;)\s*(--[\w-]+)\s*:\s*([^;]+)/g) : []) {
				own[scheme][name] = value.trim();
			}
		}

		for (const [scheme, properties] of Object.entries(own)) {
			for (const [name, value] of Object.entries(properties)) {
				if (Object.hasOwn(found[scheme], name) && found[scheme][name] !== value) {
					disputed.add(name);
				}

				found[scheme][name] = value;
			}
		}
	}

	return { ...found, disputed };
}

/** Returns the name of a property without what design systems put around the role. */
const plainName = (name) =>
	name
		.toLowerCase()
		.replace(/^--/, '')
		.replace(/^(?:md-sys-|bs-|theme-)?(?:colou?rs?-|clr-|c-)?/, '')
		.replace(/-(?:colou?r|default|base)$/, '');

/** Splits the arguments of a function at the commas that are not inside another one. */
const splitArguments = (text) => text.split(/,(?![^(]*\))/).map((part) => part.trim());

/** Puts the value of each property that a value refers to in its place, and picks the colour of a theme. */
function resolveValue(value, properties, scheme, depth = 0) {
	const resolved = value
		.replace(/light-dark\(((?:[^()]|\([^()]*(?:\([^()]*\))?[^()]*\))*)\)/g, (_, inside) => {
			const [light, dark] = splitArguments(inside);

			return (scheme === 'dark' ? dark : light) ?? '';
		})
		.replace(
			/var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/g,
			(_, name, other = '') => properties[name] ?? other,
		);

	return depth < MOST_REFERENCES && /var\(|light-dark\(/.test(resolved) && resolved !== value
		? resolveValue(resolved, properties, scheme, depth + 1)
		: resolved.trim();
}

/** Returns the values of the properties that can have a role, the best first, each with the property's own name. */
function candidatesFor(role, properties, scheme) {
	return ROLES[role].flatMap((wanted) =>
		Object.keys(properties)
			.filter((name) => plainName(name) === wanted)
			.map((name) => ({ name, value: resolveValue(properties[name], properties, scheme) })),
	);
}

/** Returns the colours of one theme, or `null` when the needed ones are not all known and agreed on, or are too alike. */
function coloursOf(properties, scheme, disputed) {
	const colours = {};

	for (const role of ['page', 'card', 'fg', 'muted', 'accent', 'line']) {
		const usable = candidatesFor(role, properties, scheme)
			.map(({ name, value }) => ({ name, colour: parseColour(value) }))
			.filter(({ colour }) => colour);
		// Some systems call a grey surface their accent, beside a primary colour, and others have only one of the two.
		const chosen =
			(role === 'accent' && usable.find(({ colour }) => colourfulness(colour) > BRAND_COLOUR)) || usable[0];

		if (chosen && NEEDED.includes(role) && disputed.has(chosen.name)) {
			return null;
		}

		colours[role] = chosen ? hexOf(chosen.colour) : null;
	}

	return NEEDED.every((role) => colours[role]) &&
		contrast(parseColour(colours.page), parseColour(colours.fg)) >= LEAST_PAIR
		? colours
		: null;
}

/**
 * Reads what the style sheets of one project say about its look.
 *
 * @param {string[]} sheets Text of the style sheets.
 * @returns {{ light: import('./find-look.mjs').Colours | null, dark: import('./find-look.mjs').Colours | null, radius: string | null, font: string | null } | null}
 *     The look, or `null` when they set no colours for the whole page, or do not agree on them.
 */
export function readTokens(sheets) {
	const { disputed, ...properties } = propertiesOf(sheets);
	const themes = { light: null, dark: null };

	for (const scheme of ['light', 'dark']) {
		const colours = coloursOf({ ...properties.default, ...properties[scheme] }, scheme, disputed);

		// A system with one theme gives the same colours for both, and they are kept under what they are.
		if (colours) {
			themes[isDark(parseColour(colours.page)) ? 'dark' : 'light'] = colours;
		}
	}

	if (!themes.light && !themes.dark) {
		return null;
	}

	const first = (role) => candidatesFor(role, properties.default, 'light')[0]?.value ?? null;

	return { ...themes, radius: first('radius'), font: first('font') };
}

/**
 * Reads the colours with which one project tells things apart, from its style sheets and from the files of its theme.
 *
 * @param {string[]} sheets Text of the style sheets.
 * @param {string[]} [themes] Text of the files that hold a theme as code.
 * @returns {Record<'light' | 'dark', import('../../render/colours/group-colours.mjs').GroupTokens | null> | null} The
 *     colours of each theme, or `null` when neither has any.
 */
export function readGroups(sheets, themes = []) {
	const { disputed, ...found } = propertiesOf(sheets);
	const inCode = readThemeFiles(themes);
	const [light, dark] = ['light', 'dark'].map((scheme) => {
		const properties = { ...found.default, ...found[scheme] };
		const agreed = Object.keys(properties).filter((name) => !disputed.has(name));

		return sortGroupTokens([
			...agreed.map((name) => [name, resolveValue(properties[name], properties, scheme)]),
			...inCode,
		]);
	});

	return light || dark ? { light, dark } : null;
}
