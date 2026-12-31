// Compares two screenshots pixel by pixel inside the browser, which already decodes and encodes
// images, and groups what changed into regions.

/** Size of the squares that changed pixels are counted in. */
const CELL = 8;

/** A channel difference at or below this is anti-aliasing noise, unless every pixel of its square has one above {@link SLIGHT}. */
const TOLERANCE = 16;

/** A channel difference above this counts where every pixel of a square has one, as when a whole area changes its colour. */
const SLIGHT = 2;

/** Changed squares this many apart belong to one region. */
const REACH = 3;

/** The most regions that get a pin, so the picture stays readable. */
const MAX_PINS = 6;

/**
 * Counts the differing pixels of two images in a grid, where a pixel that only one of them has differs. A square in which all
 * pixels differ slightly counts whole.
 *
 * @param {import('playwright-core').Page} page A blank page to work in.
 * @param {Buffer} first PNG.
 * @param {Buffer} second PNG.
 * @param {{ x: number, y: number }} [shift] How far everything in the first image has moved in the second. A pixel that only
 *     moved does not count, and neither does one that came from outside the first image.
 * @returns {Promise<{ columns: number, rows: number, width: number, height: number, counts: number[] }>}
 *     The number of differing pixels per square, row by row.
 */
export async function countDifferences(page, first, second, shift) {
	if (first.equals(second)) {
		// Every PNG has its size at these places in its header.
		const [width, height] = [first.readUInt32BE(16), first.readUInt32BE(20)];
		const [columns, rows] = [Math.ceil(width / CELL), Math.ceil(height / CELL)];

		return { columns, rows, width, height, counts: new Array(columns * rows).fill(0) };
	}

	return page.evaluate(
		async ({ images, cell, tolerance, slight, shift }) => {
			const [a, b] = await Promise.all(
				images.map(async (source) => {
					const image = new Image();

					image.src = source;
					await image.decode();

					const canvas = new OffscreenCanvas(image.width, image.height);
					const context = canvas.getContext('2d', { willReadFrequently: true });

					context.drawImage(image, 0, 0);

					return context.getImageData(0, 0, image.width, image.height);
				}),
			);
			const width = Math.max(a.width, b.width);
			const height = Math.max(a.height, b.height);
			const columns = Math.ceil(width / cell);
			const rows = Math.ceil(height / cell);
			const counts = new Array(columns * rows).fill(0);
			const slightCounts = new Array(columns * rows).fill(0);

			const isIn = (image, x, y) => x >= 0 && y >= 0 && x < image.width && y < image.height;
			const isSame = (most, x, y, fromX, fromY) => {
				const i = (fromY * a.width + fromX) * 4;
				const j = (y * b.width + x) * 4;

				return [0, 1, 2].every((channel) => Math.abs(a.data[i + channel] - b.data[j + channel]) <= most);
			};
			const hasMoved = (most, x, y) => {
				const [fromX, fromY] = [x - shift.x, y - shift.y];

				return !isIn(a, fromX, fromY) || isSame(most, x, y, fromX, fromY);
			};
			const isAlike = (most, x, y) =>
				isIn(a, x, y) && isIn(b, x, y) && (isSame(most, x, y, x, y) || (shift && hasMoved(most, x, y)));

			for (let y = 0; y < height; y += 1) {
				for (let x = 0; x < width; x += 1) {
					if (!isAlike(slight, x, y)) {
						const square = Math.floor(y / cell) * columns + Math.floor(x / cell);

						slightCounts[square] += 1;
						counts[square] += isAlike(tolerance, x, y) ? 0 : 1;
					}
				}
			}

			slightCounts.forEach((count, square) => {
				const [column, row] = [square % columns, Math.floor(square / columns)];
				const area = Math.min(cell, width - column * cell) * Math.min(cell, height - row * cell);

				if (count === area) {
					counts[square] = area;
				}
			});

			return { columns, rows, width, height, counts };
		},
		{ images: [first, second].map(toDataUri), cell: CELL, tolerance: TOLERANCE, slight: SLIGHT, shift },
	);
}

/**
 * Returns a PNG as an address that a page can load.
 *
 * @param {Buffer} png The picture.
 * @returns {string} A data URI.
 */
export function toDataUri(png) {
	return `data:image/png;base64,${png.toString('base64')}`;
}

/**
 * Keeps the differences that two captures of head both show.
 *
 * @param {Awaited<ReturnType<typeof countDifferences>>} difference Base against the first capture of head.
 * @param {Awaited<ReturnType<typeof countDifferences>>} repeated Base against the second capture of head.
 * @returns {Awaited<ReturnType<typeof countDifferences>>} The first difference without the squares that the
 *     second capture does not show as changed.
 */
export function keepRepeated(difference, repeated) {
	return { ...difference, counts: difference.counts.map((count, index) => (repeated.counts[index] > 0 ? count : 0)) };
}

/**
 * One changed part of a screenshot, in pixels.
 *
 * @typedef {{ x: number, y: number, width: number, height: number, pixels: number }} Region
 */

/**
 * Groups changed squares into regions, largest change first.
 *
 * @param {Awaited<ReturnType<typeof countDifferences>>} difference Differing pixels per square.
 * @param {number[]} [unstable] Differing pixels per square between two captures of one commit. A square
 *     that changes on its own says nothing about the pull request, so it is left out.
 * @returns {Region[]} The regions.
 */
export function findRegions({ columns, rows, width, height, counts }, unstable = []) {
	const isChanged = (index) => counts[index] > 0 && !(unstable[index] > 0);
	const seen = new Set();
	const regions = [];

	for (let start = 0; start < counts.length; start += 1) {
		if (seen.has(start) || !isChanged(start)) {
			continue;
		}

		const queue = [start];
		const region = { left: columns, top: rows, right: 0, bottom: 0, pixels: 0 };

		seen.add(start);

		while (queue.length > 0) {
			const index = queue.pop();
			const column = index % columns;
			const row = Math.floor(index / columns);

			region.left = Math.min(region.left, column);
			region.right = Math.max(region.right, column + 1);
			region.top = Math.min(region.top, row);
			region.bottom = Math.max(region.bottom, row + 1);
			region.pixels += counts[index];

			for (let y = Math.max(0, row - REACH); y <= Math.min(rows - 1, row + REACH); y += 1) {
				for (let x = Math.max(0, column - REACH); x <= Math.min(columns - 1, column + REACH); x += 1) {
					const near = y * columns + x;

					if (!seen.has(near) && isChanged(near)) {
						seen.add(near);
						queue.push(near);
					}
				}
			}
		}

		const x = region.left * CELL;
		const y = region.top * CELL;

		regions.push({
			x,
			y,
			width: Math.min(width, region.right * CELL) - x,
			height: Math.min(height, region.bottom * CELL) - y,
			pixels: region.pixels,
		});
	}

	return regions.sort((a, b) => b.pixels - a.pixels);
}

/**
 * Compares captures of both commits, leaving out what also changes between two captures of one commit.
 *
 * @param {import('playwright-core').Page} canvas A blank page to work in.
 * @param {{ base: Buffer, head: Buffer, baseAgain?: Buffer, headAgain?: Buffer }} captures PNGs. Without a second one of
 *     a commit, what it shows counts as stable.
 * @param {number[]} [known] Differing pixels per square that were found before, whose squares do not count again.
 * @param {{ x: number, y: number }} [shift] How far everything on base has moved on head, which is no difference by itself.
 * @returns {Promise<{ regions: Region[], unstable: number, counts: number[] }>} What differs, largest change first, how many
 *     squares changed by themselves on base, and the differing pixels of every square.
 */
export async function compareCaptures(canvas, { base, head, baseAgain = base, headAgain = head }, known = [], shift) {
	const [difference, repeated, noise] = await Promise.all([
		countDifferences(canvas, base, head, shift),
		countDifferences(canvas, base, headAgain, shift),
		countDifferences(canvas, base, baseAgain),
	]);

	return {
		regions: findRegions(
			keepRepeated(difference, repeated),
			noise.counts.map((count, index) => count + (known[index] ?? 0)),
		),
		unstable: noise.counts.filter((count) => count > 0).length,
		counts: difference.counts,
	};
}

/**
 * Splits regions into those that get a pin and the count of those that do not.
 *
 * @param {Region[]} regions Every region, largest change first.
 * @returns {{ pinned: Region[], unpinned: number }} The regions to pin, from top to bottom.
 */
export function choosePins(regions) {
	const pinned = regions.slice(0, MAX_PINS).sort((a, b) => a.y - b.y || a.x - b.x);

	return { pinned, unpinned: regions.length - pinned.length };
}

/**
 * Re-encodes a PNG as WebP.
 *
 * @param {import('playwright-core').Page} page A blank page to work in.
 * @param {Buffer} png The screenshot.
 * @param {number} quality From 0 to 1.
 * @returns {Promise<string>} The image as a data URI.
 */
export function toWebp(page, png, quality) {
	return page.evaluate(
		async ({ source, quality }) => {
			const image = new Image();

			image.src = source;
			await image.decode();

			const canvas = document.createElement('canvas');

			canvas.width = image.width;
			canvas.height = image.height;
			canvas.getContext('2d').drawImage(image, 0, 0);

			return canvas.toDataURL('image/webp', quality);
		},
		{ source: toDataUri(png), quality },
	);
}

/**
 * Draws base and head of each size on one picture, with the changed regions outlined, so that a whole
 * state is reviewed in a single look.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} title Name of the state.
 * @param {{ size: string, base: Buffer, head: Buffer, regions: Region[], width: number }[]} views One entry per size.
 * @returns {Promise<Buffer>} A JPEG.
 */
export async function drawContactSheet(browser, title, views) {
	const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
	const figure = (label, png, regions, shown, scale) =>
		`<figure><figcaption>${label}</figcaption><div style="width:${shown}px"><img src="${toDataUri(png)}" width="${shown}">${regions
			.map(
				({ x, y, width, height }) =>
					`<i style="left:${x * scale - 3}px;top:${y * scale - 3}px;width:${width * scale + 6}px;height:${height * scale + 6}px"></i>`,
			)
			.join('')}</div></figure>`;
	const rows = views.map(({ size, base, head, regions, width }) => {
		const shown = size === 'mobile' ? 300 : 670;
		const scale = shown / width;

		return `<section>${figure(`${size} · base`, base, [], shown, scale)}${figure(`${size} · head`, head, regions, shown, scale)}</section>`;
	});

	try {
		await page.setContent(`<style>
			body{margin:0;padding:12px;font:600 15px system-ui,sans-serif;background:#fff;color:#1f2328}
			h1{font-size:18px;margin:0 0 8px} section{display:flex;gap:16px;margin-bottom:14px} figure{margin:0}
			figcaption{margin-bottom:4px} div{position:relative;outline:1px solid #8b949e} img{display:block}
			i{position:absolute;border:2px solid #cf222e;border-radius:3px;box-sizing:border-box}
		</style><h1></h1>${rows.join('')}`);
		await page.locator('h1').evaluate((heading, text) => {
			heading.textContent = text;
		}, title);

		return await page.screenshot({ fullPage: true, type: 'jpeg', quality: 80 });
	} finally {
		await page.close();
	}
}
