import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import {
	choosePins,
	compareCaptures,
	countDifferences,
	drawContactSheet,
	findRegions,
	keepRepeated,
	toWebp,
} from './compare-images.mjs';

/** Returns a grid of `columns` by `rows` squares holding `changed` pixels at each listed index. */
function grid(columns, rows, changed) {
	const counts = new Array(columns * rows).fill(0);

	for (const [index, pixels] of Object.entries(changed)) {
		counts[index] = pixels;
	}

	return { columns, rows, width: columns * 8, height: rows * 8, counts };
}

describe('findRegions', () => {
	it('joins nearby squares and separates distant ones, largest change first', () => {
		const regions = findRegions(grid(20, 2, { 0: 5, 2: 5, 19: 64 }));

		assert.deepEqual(regions, [
			{ x: 152, y: 0, width: 8, height: 8, pixels: 64 },
			{ x: 0, y: 0, width: 24, height: 8, pixels: 10 },
		]);
	});

	it('leaves out squares that change on their own', () => {
		assert.deepEqual(findRegions(grid(4, 1, { 0: 9 }), [3, 0, 0, 0]), []);
	});

	it('finds nothing in identical images', () => {
		assert.deepEqual(findRegions(grid(4, 4, {})), []);
	});
});

describe('keepRepeated', () => {
	it('drops a square that only one capture of head shows as changed', () => {
		const { counts } = keepRepeated(grid(4, 1, { 0: 21, 2: 64 }), grid(4, 1, { 2: 60, 3: 21 }));

		assert.deepEqual(counts, [0, 0, 64, 0]);
	});
});

describe('choosePins', () => {
	it('pins the six largest from top to bottom and counts the rest', () => {
		const regions = Array.from({ length: 8 }, (_, index) => ({ x: 0, y: 80 - index * 10, pixels: 100 - index }));
		const { pinned, unpinned } = choosePins(regions);

		assert.deepEqual(
			pinned.map(({ y }) => y),
			[30, 40, 50, 60, 70, 80],
		);
		assert.equal(unpinned, 2);
	});
});

describe('image work in the browser', () => {
	let browser;
	let page;
	let plain;
	let marked;

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage({ viewport: { width: 160, height: 80 } });
		await page.setContent('<body style="margin:0;background:#fff">');
		plain = await page.screenshot();
		await page.setContent(
			'<body style="margin:0;background:#fff"><div style="position:absolute;left:80px;top:16px;width:16px;height:8px;background:#0969da">',
		);
		marked = await page.screenshot();
	});

	after(() => browser?.close());

	it('finds exactly the square that was drawn', async () => {
		const [region, ...others] = findRegions(await countDifferences(page, plain, marked));

		assert.deepEqual(region, { x: 80, y: 16, width: 16, height: 8, pixels: 128 });
		assert.deepEqual(others, []);
	});

	it('finds a slight change of a whole area, and not one of single pixels', async () => {
		const draw = async (style) => {
			await page.setContent(
				`<body style="margin:0;background:#fff"><div style="position:absolute;left:80px;top:16px;${style}">`,
			);

			return page.screenshot();
		};
		const grey = await draw('width:16px;height:16px;background:#f0f0f0');
		const dot = await draw('width:4px;height:4px;background:#f0f0f0');

		assert.deepEqual(findRegions(await countDifferences(page, plain, grey)), [
			{ x: 80, y: 16, width: 16, height: 16, pixels: 256 },
		]);
		assert.deepEqual(findRegions(await countDifferences(page, plain, dot)), []);
	});

	it('finds nothing between a screenshot and itself', async () => {
		assert.deepEqual(findRegions(await countDifferences(page, marked, marked)), []);
	});

	it('compares two commits without what changes by itself on either', async () => {
		const compare = async (captures) => {
			const { regions, unstable } = await compareCaptures(page, captures);

			return [regions.length, unstable];
		};

		assert.deepEqual(await compare({ base: plain, head: marked }), [1, 0]);
		assert.deepEqual(await compare({ base: plain, head: marked, headAgain: plain }), [0, 0]);
		assert.deepEqual(await compare({ base: plain, baseAgain: marked, head: marked }), [0, 2]);
	});

	it('leaves out what only moved with the view, and keeps what is new', async () => {
		const draw = async (...lefts) => {
			await page.setContent(
				`<body style="margin:0;background:#fff">${lefts.map((left) => `<div style="position:absolute;left:${left}px;top:16px;width:16px;height:8px;background:#0969da"></div>`).join('')}`,
			);

			return page.screenshot();
		};
		const [base, head] = [await draw(16), await draw(56, 112)];
		const compare = async (shift) =>
			(await compareCaptures(page, { base, head }, [], shift)).regions.map(({ x }) => x);

		assert.deepEqual(await compare({ x: 40, y: 0 }), [112]);
		assert.equal((await compare()).length, 3);
	});

	it('encodes WebP', async () => {
		assert.match(await toWebp(page, marked, 0.8), /^data:image\/webp;base64,/);
	});

	it('draws one picture of every view', async () => {
		const view = { base: plain, head: marked, regions: [{ x: 80, y: 16, width: 16, height: 8 }], width: 160 };
		const sheet = await drawContactSheet(browser, 'home <1>', [
			{ size: 'desktop', ...view },
			{ size: 'mobile', ...view },
		]);

		const outlines = await page.evaluate(
			async (source) => {
				const picture = await createImageBitmap(await (await fetch(source)).blob());
				const context = new OffscreenCanvas(picture.width, picture.height).getContext('2d');

				context.drawImage(picture, 0, 0);

				const { data } = context.getImageData(0, 0, picture.width, picture.height);
				const rows = new Set();

				for (let index = 0; index < data.length; index += 4) {
					if (data[index] > 180 && data[index + 1] < 80 && data[index + 2] < 90) {
						rows.add(Math.floor(index / 4 / picture.width));
					}
				}

				return [...rows].filter((row, index, all) => index === 0 || row - all[index - 1] > 20).length;
			},
			`data:image/jpeg;base64,${sheet.toString('base64')}`,
		);

		assert.equal(outlines, 2, 'one outlined region for each size');
	});
});
