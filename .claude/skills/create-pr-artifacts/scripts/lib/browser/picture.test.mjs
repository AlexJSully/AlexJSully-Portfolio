import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { toPicture } from './picture.mjs';

/** The markup of a small interface with a few colours, one of them on a small tag alone. */
const SCREEN = `<body style="margin:0;background:#fff;font:14px sans-serif">${'<p style="margin:4px;color:#1f2328">A line of text on a page, <a href="#x">with a link</a></p>'.repeat(12)}<b style="position:absolute;left:300px;top:4px;width:20px;height:12px;background:#8250df"></b>`;

/** Markup of a picture in which each pixel has a colour of its own, as in a photograph. */
const NOISE = `<body style="margin:0"><canvas width="400" height="300"></canvas><script>
	const canvas = document.querySelector('canvas').getContext('2d');
	const image = canvas.createImageData(400, 300);
	let seed = 1;
	for (let index = 0; index < image.data.length; index += 1) {
		seed = (seed * 48271) % 2147483647;
		image.data[index] = index % 4 === 3 ? 255 : seed % 256;
	}
	canvas.putImageData(image, 0, 0);
</script>`;

describe('toPicture', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage({ viewport: { width: 400, height: 300 } });
	});

	after(() => browser.close());

	const shoot = async (html) => {
		await page.setContent(html);

		return page.screenshot();
	};

	/** Reads the colour of one pixel of an encoded picture. */
	const colourAt = (source, x, y) =>
		page.evaluate(
			async ({ source, x, y }) => {
				const image = new Image();

				image.src = source;
				await image.decode();

				const canvas = document.createElement('canvas');

				[canvas.width, canvas.height] = [image.width, image.height];

				const context = canvas.getContext('2d');

				context.drawImage(image, 0, 0);

				return [image.width, image.height, ...context.getImageData(x, y, 1, 1).data];
			},
			{ source, x, y },
		);

	for (const colours of [256, 32, 16]) {
		it(`keeps the exact colours of an interface with ${colours} colours, down to a small tag`, async () => {
			const picture = await toPicture(page, await shoot(SCREEN), { quality: 0.9, colours });

			assert.match(picture, /^data:image\/png;base64,/);
			assert.deepEqual(await colourAt(picture, 390, 290), [400, 300, 255, 255, 255, 255]);
			assert.deepEqual(await colourAt(picture, 310, 10), [400, 300, 0x82, 0x50, 0xdf, 255]);
		});
	}

	it('gets smaller with fewer colours', async () => {
		const png = await shoot(SCREEN);
		const [many, few] = [
			await toPicture(page, png, { quality: 0.9, colours: 256 }),
			await toPicture(page, png, { quality: 0.9, colours: 32 }),
		];

		assert.ok(few.length < many.length, `${few.length} and ${many.length}`);
	});

	it('encodes a photograph as WebP, which a few colours would spoil', async () => {
		const png = await shoot(NOISE);

		assert.match(await toPicture(page, png, { quality: 0.45, colours: 32 }), /^data:image\/webp;base64,/);
	});
});
