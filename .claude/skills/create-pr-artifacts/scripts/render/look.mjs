// Gives an artifact the look of the project it is about, over the standard one of page.mjs. Colours are computed and
// written again, so nothing that a project wrote reaches the page as CSS.
import { contrast, hexOf, isDark, makeReadable, mix, parseColour } from '../lib/core/colour.mjs';
import { GROUPS } from './chip.mjs';
import { SURFACES, declare, pickGroupColours } from './group-colours.mjs';

const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

/** The colours of the two commits in a video, on a light and on a dark background. */
const SIDES = { light: ['#1158c7', '#196c2e'], dark: ['#79b8ff', '#56d364'] };

/** How much of the accent is in the background behind text of that colour. */
const TINT = 0.14;

/** The least contrast of a line that is seen as one. */
const LEAST_LINE = 1.2;

/** The roundest corner of a card, in pixels, and the size of `1rem`. */
const MAX_RADIUS = 20;
const REM = 16;

/** Fonts that a browser picks itself, and names of fonts that a reader's computer cannot have. */
const GENERIC =
	/^(?:(?:ui-)?(?:sans-serif|serif|monospace|rounded)|system-ui|cursive|fantasy|math|emoji|inherit|initial|unset|.*fallback.*)$/i;

/** The most fonts named before the reader's own. */
const MAX_FONTS = 3;

/**
 * Computes every colour of a page from the few that a project names.
 *
 * @param {import('../lib/project/find-look.mjs').Colours | null} colours Colours of one theme.
 * @param {import('./group-colours.mjs').GroupTokens | null} [tokens] The colours with which the project tells things apart.
 * @returns {Record<string, string> | null} The value of each custom property of the page, or `null` when text cannot be
 *     read on these colours.
 */
export function paletteOf(colours, tokens = null) {
	if (!colours) {
		return null;
	}

	const read = (role) => parseColour(colours[role] ?? undefined);
	const [page, text, accentColour] = [read('page'), read('fg'), read('accent')];

	if (!page || !text || !accentColour) {
		return null;
	}

	const named = read('card');
	// A named card on the other side of the page's text belongs to something else, such as a banner.
	const card = named && isDark(named) === isDark(page) ? named : mix(page, WHITE, isDark(page) ? 0.05 : 0.6);
	const inset = mix(card, text, 0.05);
	const surfaces = [page, card, inset];
	const accentBack = mix(card, accentColour, TINT);
	const line = read('line');
	const readable = {
		fg: makeReadable(text, [...surfaces, accentBack]),
		muted: makeReadable(read('muted') ?? mix(text, card, 0.35), [...surfaces, accentBack]),
		accent: makeReadable(accentColour, [...surfaces, accentBack]),
	};

	if (Object.values(readable).includes(null)) {
		return null;
	}

	const surfacesAsText = { page, card, inset, fg: readable.fg };
	const groups = pickGroupColours(
		Object.fromEntries(Object.entries(surfacesAsText).map(([name, colour]) => [name, hexOf(colour)])),
		tokens,
	);

	if (!groups) {
		return null;
	}

	const palette = {
		page,
		card,
		inset,
		line: line && contrast(line, card) >= LEAST_LINE ? line : mix(card, text, 0.2),
		...readable,
		'accent-bg': accentBack,
		'on-accent': isDark(readable.accent) ? WHITE : BLACK,
	};

	return {
		...Object.fromEntries(Object.entries(palette).map(([name, colour]) => [name, hexOf(colour)])),
		...groups.colours,
	};
}

/** Returns the palettes of a look, light and dark, or none for a look without usable colours. */
const palettesOf = (look) => ({
	light: paletteOf(look?.light ?? null, look?.groups?.light),
	dark: paletteOf(look?.dark ?? null, look?.groups?.dark),
});

/** Returns what the groups of a look stand on in each theme that its pages have. */
function groupThemes(look) {
	const { light, dark } = palettesOf(look);

	return light || dark ? { light, dark } : SURFACES;
}

/**
 * Names the groups that have a standard colour in a look, because the project has none for them or one that is too close
 * to that of another group.
 *
 * @param {import('../lib/project/find-look.mjs').Look | null | undefined} look The look.
 * @returns {string[]} The groups.
 */
export function standardGroups(look) {
	const picked = Object.entries(groupThemes(look))
		.filter(([, surfaces]) => surfaces)
		.map(([theme, surfaces]) => pickGroupColours(surfaces, look?.groups?.[theme]).own);

	return GROUPS.filter((group) => group !== 'fact' && !picked.every((own) => own.includes(group)));
}

/** Returns the corner radius of a look in pixels, or `null` without one. */
function radiusOf(radius) {
	const [, size, unit] = /^(\d*\.?\d+)(px|rem|em)?$/.exec(radius ?? '') ?? [];

	return size === undefined
		? null
		: Math.min(MAX_RADIUS, Math.round(Number(size) * (unit && unit !== 'px' ? REM : 1)));
}

/**
 * Returns the fonts of a look, as CSS, with the reader's own font for a computer without them.
 *
 * @param {string | null} font Names of fonts, as CSS.
 * @returns {string | null} The fonts, or `null` when they name none.
 */
export function fontsOf(font) {
	const all = (font ?? '').split(',').map((name) => name.trim().replace(/^["']|["']$/g, ''));
	const names = all
		// Build tools put underscores and a hash around the name of a font that they serve.
		.map((name) => name.replace(/^__(.+)_[\da-f]{6}$/, '$1').replaceAll('_', ' '))
		.filter((name) => /^[a-z][\w .-]{0,40}$/i.test(name) && !GENERIC.test(name))
		.slice(0, MAX_FONTS);
	const own = all.map((name) => name.toLowerCase()).find((name) => name === 'serif' || name === 'monospace');

	return names.length > 0 ? [...names.map((name) => `"${name}"`), own ?? 'system-ui,sans-serif'].join(',') : null;
}

/**
 * Returns the styles that give a page a look. They stand after every other style of the page.
 *
 * @param {import('../lib/project/find-look.mjs').Look | null | undefined} look The look.
 * @returns {string} CSS, which is empty without a look.
 */
export function lookStyle(look) {
	if (!look) {
		return '';
	}

	const { light, dark } = palettesOf(look);
	const rules = [];

	if (light || dark) {
		const scheme = light && dark ? 'light dark' : light ? 'light' : 'dark';
		const radius = radiusOf(look.radius);
		const fonts = fontsOf(look.font);

		rules.push(
			`:root{color-scheme:${scheme};${declare(light, dark)}}`,
			'.pin,.pin-list i{background:var(--accent);color:var(--on-accent)}',
			'@media (prefers-contrast:more){:root{--line:var(--muted)}}',
			...(radius === null ? [] : [`.card{border-radius:${radius}px}`]),
			// The boxes of a diagram are measured for the reader's own font.
			...(fonts ? [`body{font-family:${fonts}}`, 'svg{font-family:system-ui,sans-serif}'] : []),
		);
	} else if (look.groups) {
		const [onLight, onDark] = ['light', 'dark'].map(
			(theme) => pickGroupColours(SURFACES[theme], look.groups[theme]).colours,
		);

		rules.push(`:root{${declare(onLight, onDark)}}`);
	}

	if (look.icon) {
		rules.push('.brand{width:18px;height:18px;margin-right:6px;object-fit:contain;vertical-align:-4px}');
	}

	return rules.length > 0 ? `\n${rules.join('\n')}\n` : '';
}

/** Returns a name as it is compared, without case, spaces and signs. */
const plain = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Returns the project's icon and its name, for the line above the heading. The name is left out where the repository
 * says the same.
 *
 * @param {import('../lib/project/find-look.mjs').Look | null | undefined} look The look.
 * @param {string} repo `owner/name`.
 * @returns {{ icon: string | null, name: string | null }} The address of the icon, and the name as plain text.
 */
export function brandOf(look, repo) {
	const icon = /^data:image\/[a-z+.-]+;base64,[\w+/=]+$/.test(look?.icon ?? '') ? look.icon : null;

	return { icon, name: look?.name && plain(look.name) !== plain(repo.split('/')[1]) ? look.name : null };
}

/**
 * Returns the colours of a video, which has one theme. It is the light one where a project has both.
 *
 * @param {import('../lib/project/find-look.mjs').Look | null | undefined} look The look.
 * @returns {{ background: [string, string], title: string, text: string, sides: [string, string] } | null} The colours,
 *     or `null` for the standard ones.
 */
export function stageColours(look) {
	const { light, dark } = palettesOf(look);
	const palette = light ?? dark;

	if (!palette) {
		return null;
	}

	const from = parseColour(palette.page);
	// A second colour that is a little further along keeps the windows apart from what is behind them.
	const to = mix(mix(from, parseColour(palette.fg), 0.06), parseColour(palette.accent), 0.1);
	const write = (colour) => makeReadable(parseColour(colour), [from, to]);
	const colours = [palette.fg, palette.muted, ...SIDES[light ? 'light' : 'dark']].map(write);

	if (colours.includes(null)) {
		return null;
	}

	const [title, text, before, after] = colours.map(hexOf);

	return { background: [hexOf(from), hexOf(to)], title, text, sides: [before, after] };
}
