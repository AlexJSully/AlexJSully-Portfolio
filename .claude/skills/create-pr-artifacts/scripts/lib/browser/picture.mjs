// Encodes a screenshot for a page. An interface has few colours, so a picture of it with a short list of colours is smaller and
// sharper than WebP, which in turn suits photographs.
import { crc32, deflateSync } from 'node:zlib';
import { toDataUri, toWebp } from './compare-images.mjs';

/** The first bytes of every PNG. */
const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

/** The most colours of a screenshot that is still an interface. A photograph has more. */
const MAX_SEEN = 20_000;

/** Returns one part of a PNG: its length, its name, its data and its checksum. */
function chunkOf(name, data) {
	const named = Buffer.concat([Buffer.from(name), data]);
	const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];

	length.writeUInt32BE(data.length);
	sum.writeUInt32BE(crc32(named));

	return Buffer.concat([length, named, sum]);
}

/** Writes a PNG whose pixels are places in a list of colours, each in half a byte where the list is short enough. */
function writePng({ width, height, palette, places }) {
	const isHalf = palette.length <= 16;
	const stride = isHalf ? Math.ceil(width / 2) : width;
	const rows = Buffer.alloc((stride + 1) * height);

	for (let y = 0; y < height; y += 1) {
		const row = y * (stride + 1) + 1;

		for (let x = 0; x < width; x += 1) {
			const place = places[y * width + x];

			if (isHalf) {
				rows[row + (x >> 1)] |= x % 2 === 0 ? place << 4 : place;
			} else {
				rows[row + x] = place;
			}
		}
	}

	const header = Buffer.alloc(13);

	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = isHalf ? 4 : 8;
	header[9] = 3;

	return Buffer.concat([
		SIGNATURE,
		chunkOf('IHDR', header),
		chunkOf('PLTE', Buffer.from(palette.flat())),
		chunkOf('IDAT', deflateSync(rows, { level: 9, memLevel: 9 })),
		chunkOf('IEND', Buffer.alloc(0)),
	]);
}

/**
 * Runs in the page: gives each pixel its nearest colour of a short list. The list starts with the most common colours, and goes
 * on with common ones that are unlike those before, so that a small tag keeps its colour beside many shades of grey text.
 * Returns `null` for a photograph.
 */
async function reduceColours({ source, colours, maxSeen }) {
	const image = new Image();

	image.src = source;
	await image.decode();

	const canvas = document.createElement('canvas');

	[canvas.width, canvas.height] = [image.width, image.height];

	const context = canvas.getContext('2d', { willReadFrequently: true });

	context.drawImage(image, 0, 0);

	const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
	const pixels = new Uint32Array(data.buffer);
	const counts = new Map();

	for (const pixel of pixels) {
		counts.set(pixel, (counts.get(pixel) ?? 0) + 1);

		if (counts.size > maxSeen) {
			return null;
		}
	}

	const channelsOf = (pixel) => [pixel & 255, (pixel >> 8) & 255, (pixel >> 16) & 255];
	const common = [...counts].sort(([, one], [, other]) => other - one).map(([pixel]) => pixel);
	const chosen = new Set(common.slice(0, colours / 2));
	const palette = [...chosen].map(channelsOf);
	const farthest = ([red, green, blue], [r, g, b]) =>
		Math.max(Math.abs(red - r), Math.abs(green - g), Math.abs(blue - b));

	for (const least of [32, 12, 0]) {
		for (const pixel of common) {
			if (palette.length >= colours) {
				break;
			}

			const channels = channelsOf(pixel);

			if (!chosen.has(pixel) && palette.every((other) => farthest(channels, other) >= least)) {
				chosen.add(pixel);
				palette.push(channels);
			}
		}
	}

	const nearest = new Map();

	for (const pixel of counts.keys()) {
		const [red, green, blue] = channelsOf(pixel);
		let [place, least] = [0, Infinity];

		for (const [index, [r, g, b]] of palette.entries()) {
			const away = (red - r) ** 2 + (green - g) ** 2 + (blue - b) ** 2;

			if (away < least) {
				[place, least] = [index, away];
			}
		}

		nearest.set(pixel, place);
	}

	const places = Array.from(pixels, (pixel) => String.fromCharCode(nearest.get(pixel))).join('');

	return { width: canvas.width, height: canvas.height, palette, places: btoa(places) };
}

/**
 * Encodes a screenshot in the smaller of two ways: as WebP, or with a short list of colours where it shows an interface.
 *
 * @param {import('playwright-core').Page} page A blank page to work in.
 * @param {Buffer} png The screenshot.
 * @param {{ quality: number, colours: number }} effort Quality of the WebP between 0 and 1, and the most colours of the list,
 *     up to 256.
 * @returns {Promise<string>} A data URI.
 */
export async function toPicture(page, png, { quality, colours }) {
	const webp = await toWebp(page, png, quality);
	const reduced = await page.evaluate(reduceColours, { source: toDataUri(png), colours, maxSeen: MAX_SEEN });

	if (!reduced) {
		return webp;
	}

	const listed = toDataUri(writePng({ ...reduced, places: Buffer.from(reduced.places, 'base64') }));

	return listed.length < webp.length ? listed : webp;
}
