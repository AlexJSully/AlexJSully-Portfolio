// Reads colours as CSS writes them, writes them again as `#rrggbb`, and keeps text readable on them.

/**
 * A colour without transparency: red, green and blue from 0 to 255.
 *
 * @typedef {[number, number, number]} Colour
 */

const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

/** The least contrast of text that the Web Content Accessibility Guidelines ask for at level AA. */
export const READABLE = 4.5;

/** How many steps a colour takes on its way to black or white while it is made readable. */
const STEPS = 20;

/** The least part of a colour that hides what is behind it well enough to be read as that colour. */
const LEAST_ALPHA = 0.95;

const clamp = (value, most) => Math.min(most, Math.max(0, value));

/** Reads a number or a percentage of `whole`. */
const numberOf = (text, whole = 1) => (text.endsWith('%') ? (Number.parseFloat(text) / 100) * whole : Number(text));

/** How many degrees each other unit of an angle is. */
const DEGREES = { turn: 360, rad: 180 / Math.PI, grad: 0.9 };

/** Reads an angle, which is in degrees unless it says otherwise. */
const degreesOf = (text) => Number.parseFloat(text) * (DEGREES[/turn$|g?rad$/.exec(text)] ?? 1);

function fromHsl([hue, saturation, lightness]) {
	const [h, s, l] = [
		degreesOf(hue),
		clamp(Number.parseFloat(saturation) / 100, 1),
		clamp(Number.parseFloat(lightness) / 100, 1),
	];
	const channel = (offset) => {
		const at = (offset + h / 30 + 12) % 12;

		return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(at - 3, 9 - at, 1)));
	};

	return [channel(0), channel(8), channel(4)];
}

/** Converts from OKLCH, with the matrices of the CSS Color Module. */
function fromOklch([lightness, chroma, hue]) {
	const l = numberOf(lightness);
	const c = numberOf(chroma, 0.4);
	const angle = (degreesOf(hue) * Math.PI) / 180;
	const [a, b] = [c * Math.cos(angle), c * Math.sin(angle)];
	const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;

	return [
		4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
		-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
		-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
	].map((value) => 255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055));
}

const FUNCTIONS = {
	rgb: (parts) => parts.map((part) => numberOf(part, 255)),
	hsl: fromHsl,
	oklch: fromOklch,
};

/**
 * Reads a colour.
 *
 * @param {string | undefined} text A value of CSS, such as `#0969da`, `rgb(9 105 218)`, `oklch(0.6 0.2 260)`, or the
 *     three numbers `222 47% 11%` that some design systems keep for `hsl()`.
 * @returns {Colour | null} The colour, or `null` for anything else and for one that shows what is behind it.
 */
export function parseColour(text = '') {
	const value = text.trim().toLowerCase();
	const [, hex] = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.exec(value) ?? [];

	if (hex) {
		const pairs = hex.length < 6 ? [...hex].map((digit) => digit + digit) : hex.match(/../g);
		const [red, green, blue, alpha = 255] = pairs.map((pair) => Number.parseInt(pair, 16));

		return alpha / 255 < LEAST_ALPHA ? null : [red, green, blue];
	}

	if (value === 'white' || value === 'black') {
		return value === 'white' ? WHITE : BLACK;
	}

	const [, name = 'hsl', inside] =
		/^(rgb|hsl|oklch)a?\(([^()]*)\)$/.exec(value) ??
		/^()([\d.]+ [\d.]+% [\d.]+%)$/.exec(value)?.with(1, undefined) ??
		[];
	const [red, green, blue, alpha = '1', ...more] = (inside ?? '').split(/[\s,/]+/).filter(Boolean);

	if (blue === undefined || more.length > 0 || !(numberOf(alpha) >= LEAST_ALPHA)) {
		return null;
	}

	const colour = FUNCTIONS[name]([red, green, blue]).map((channel) => Math.round(clamp(channel, 255)));

	return colour.every(Number.isFinite) ? colour : null;
}

/** Writes a colour as `#rrggbb`. */
export const hexOf = (colour) =>
	`#${colour.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;

/** Returns the colour that is `part` of the way from one to another. */
export const mix = (from, to, part) => from.map((channel, index) => channel + (to[index] - channel) * part);

/** Returns how light a colour is, from 0 to 1, as contrast counts it. */
function luminance(colour) {
	const [red, green, blue] = colour.map((channel) => {
		const share = channel / 255;

		return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
	});

	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Returns the contrast between two colours, from 1 to 21. */
export function contrast(one, other) {
	const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);

	return (light + 0.05) / (dark + 0.05);
}

/** Returns whether a colour is dark, so that white text stands out from it more than black text does. */
export const isDark = (colour) => contrast(colour, WHITE) > contrast(colour, BLACK);

/** How far from grey a colour is that a reader takes for the colour of a brand. */
export const BRAND_COLOUR = 0.15;

/** The least contrast between a page and its text that shows both were read right and belong together. */
export const LEAST_PAIR = 3;

/** Returns how far a colour is from grey, from 0 to 1. */
export const colourfulness = (colour) => (Math.max(...colour) - Math.min(...colour)) / 255;

/**
 * Moves a colour towards black, or towards white when the first background is dark, until it can be read on every one.
 *
 * @param {Colour} colour The colour of the text.
 * @param {Colour[]} backgrounds What it is written on.
 * @param {number} [least] The contrast that it needs.
 * @returns {Colour | null} The first colour on the way that can be read, or `null` when there is none.
 */
export function makeReadable(colour, backgrounds, least = READABLE) {
	const target = isDark(backgrounds[0]) ? WHITE : BLACK;

	for (let step = 0; step <= STEPS; step += 1) {
		// What is written has whole numbers, so those are what has to be readable.
		const tried = mix(colour, target, step / STEPS).map(Math.round);

		if (backgrounds.every((background) => contrast(tried, background) >= least)) {
			return tried;
		}
	}

	return null;
}

/**
 * Returns where a colour is in OKLab, where equal distances look about equally large.
 *
 * @param {Colour} colour The colour.
 * @returns {[number, number, number]} How light it is, and its place from green to red and from blue to yellow.
 */
export function toOklab(colour) {
	const [red, green, blue] = colour.map((channel) => {
		const share = channel / 255;

		return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
	});
	const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
	const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
	const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);

	return [
		0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
		1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
		0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
	];
}

/** Returns how different two colours look, where 0 is the same and black and white are 1 apart. */
export function difference(one, other) {
	const [from, to] = [toOklab(one), toOklab(other)];

	return Math.hypot(...from.map((value, index) => value - to[index]));
}

/** Returns how many degrees the hues of two colours are apart, from 0 to 180. */
export function hueDifference(one, other) {
	const [from, to] = [one, other].map((colour) => {
		const [, a, b] = toOklab(colour);

		return (Math.atan2(b, a) * 180) / Math.PI;
	});
	const apart = Math.abs(from - to);

	return Math.min(apart, 360 - apart);
}

/**
 * Turns the hue of a colour, and keeps how light and how far from grey it is.
 *
 * @param {Colour} colour The colour.
 * @param {number} degrees How far to turn it.
 * @returns {Colour} The colour, within what a screen shows.
 */
export function turnHue(colour, degrees) {
	const [lightness, a, b] = toOklab(colour);
	const hue = (Math.atan2(b, a) * 180) / Math.PI + degrees;

	return fromOklch([String(lightness), String(Math.hypot(a, b)), String(hue)]).map((channel) =>
		Math.round(clamp(channel, 255)),
	);
}
