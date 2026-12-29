import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { openTestBrowser } from '../test-support/browser.mjs';
import { ZOOMABLE, ZOOM_BUTTONS, ZOOM_STYLE } from './zoom.mjs';

const drawing = (id) =>
	`<svg class="drawing" id="${id}" viewBox="0 0 800 400" style="--w:800"><rect class="box" x="380" y="180" width="40" height="40"/></svg>`;
const PAGE = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}.sr{position:absolute;clip-path:inset(50%)}.diagram{width:min(600px,100%);height:300px;overflow:auto}.diagram svg{display:block}${ZOOM_STYLE}</style>
<div class="viewer"${ZOOMABLE}>${ZOOM_BUTTONS}<div class="diagram" tabindex="0">${drawing('one')}${drawing('two')}</div></div>
<div class="viewer"${ZOOMABLE}>${ZOOM_BUTTONS}<div class="diagram">${drawing('other')}</div></div><p style="height:2000px"></p>`;

describe('the zoom of a diagram', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser.close());

	// Each test has a page of its own, because the browser remembers which element a wheel scrolls.
	beforeEach(async () => {
		page = await browser.newPage({ viewport: { width: 700, height: 500 } });
		page.setDefaultTimeout(5000);
		await page.setContent(PAGE);
	});

	afterEach(() => page.close());

	const width = async (id = 'one') => Math.round((await page.locator(`#${id}`).boundingBox()).width);
	const press = (name, place = 0) => page.getByRole('button', { name }).nth(place).click();
	const middleOf = async (selector) => {
		const { x, y, width: wide, height } = await page.locator(selector).boundingBox();

		return [x + wide / 2, y + height / 2];
	};

	it('zooms both sides together with its buttons, and leaves another diagram alone', async () => {
		await press('Zoom in');
		assert.deepEqual([await width(), await width('two'), await width('other')], [1000, 1000, 800]);
		assert.equal(await page.getByRole('status').first().textContent(), 'Zoom 125%');
		await press('Zoom out');
		await press('Zoom out');
		assert.equal(await width(), 640);
		await press('Back to 100%');
		assert.equal(await width(), 800);
	});

	it('fits all of it, and never more than its own size', async () => {
		await press('Fit all of it');
		assert.ok((await width()) <= 304, `it is ${await width()} px wide`);
		assert.deepEqual(
			await page
				.locator('.diagram')
				.first()
				.evaluate((frame) => [
					frame.scrollWidth > frame.clientWidth + 1,
					frame.scrollHeight > frame.clientHeight + 1,
				]),
			[false, false],
		);
	});

	it('stops at a quarter and at four times its size', async () => {
		for (let count = 0; count < 12; count += 1) {
			await press('Zoom in');
		}

		assert.equal(await width(), 3200);

		for (let count = 0; count < 20; count += 1) {
			await press('Zoom out');
		}

		assert.equal(await width(), 200);
	});

	it('works from the keyboard, and leaves the shortcuts of the browser alone', async () => {
		await page.locator('.diagram').first().focus();
		await page.keyboard.press('+');
		assert.equal(await width(), 1000);
		await page.keyboard.press('-');
		await page.keyboard.press('-');
		assert.equal(await width(), 640);
		await page.keyboard.press('0');
		assert.equal(await width(), 800);
		await page.keyboard.press('Control+-');
		assert.equal(await width(), 800);
	});

	it('zooms on Ctrl or ⌘ with the wheel, and keeps the place under the pointer', async () => {
		await page
			.locator('.diagram')
			.first()
			.evaluate((frame) => frame.scrollTo(120, 80));

		const [x, y] = await middleOf('#one .box');

		await page.mouse.move(x, y);
		await page.keyboard.down('Control');
		await page.mouse.wheel(0, -100);
		await page.keyboard.up('Control');
		await page.waitForFunction(() => document.querySelector('#one').getBoundingClientRect().width > 900);

		const [nextX, nextY] = await middleOf('#one .box');

		assert.ok(Math.hypot(nextX - x, nextY - y) < 2, `it moved by ${nextX - x}, ${nextY - y}`);
		assert.equal(await page.evaluate(() => scrollY), 0);
	});

	const first = () => page.locator('.diagram').first();
	const scrolled = () => first().evaluate(({ scrollLeft, scrollTop }) => [scrollLeft, scrollTop]);

	it('zooms on the wheel alone once the pointer moves inside, and keeps the frame as tall as it is', async () => {
		const { height } = await first().boundingBox();

		await page.mouse.move(300, 200);
		await page.mouse.move(310, 200);
		await page.mouse.wheel(0, 60);
		await page.waitForFunction(() => document.querySelector('#one').getBoundingClientRect().width < 700);
		assert.equal((await first().boundingBox()).height, height);
		assert.equal(await page.evaluate(() => scrollY), 0);
	});

	it('lets a page that is already scrolling pass over it, until the wheel rests', async () => {
		await page.addStyleTag({ content: '.viewer{margin-top:300px}.diagram{height:auto}' });
		await page.mouse.move(300, 250);

		for (let count = 0; count < 5; count += 1) {
			await page.mouse.wheel(0, 40);
			await page.waitForTimeout(50);
		}

		await page.waitForFunction(() => scrollY >= 200);
		assert.equal(await width(), 800);
		await page.waitForTimeout(350);
		await page.mouse.wheel(0, 40);
		await page.waitForFunction(() => document.querySelector('#one').getBoundingClientRect().width < 700);
	});

	it('scrolls the page on a new turn of the wheel that has nothing left to zoom', async () => {
		await page.mouse.move(300, 200);
		await page.mouse.move(310, 200);

		// The browser joins turns of the wheel that come within one frame.
		for (let count = 0; count < 8; count += 1) {
			await page.mouse.wheel(0, 100);
			await page.waitForTimeout(40);
		}

		await page.waitForFunction(() => document.querySelector('#one').getBoundingClientRect().width === 200);
		assert.equal(await page.evaluate(() => scrollY), 0);
		await page.waitForTimeout(350);
		await page.mouse.wheel(0, 100);
		await page.waitForFunction(() => scrollY > 0);
	});

	it('moves sideways on a sideways wheel', async () => {
		await page.mouse.move(300, 200);
		await page.mouse.move(310, 200);
		await page.mouse.wheel(60, 0);
		await page.waitForFunction(() => document.querySelector('.diagram').scrollLeft > 0);
		assert.equal(await width(), 800);
	});

	it('moves by dragging, and does not select the box under the pointer', async () => {
		await page.evaluate(() => {
			document.querySelector('#one .box').addEventListener('click', () => {
				document.body.dataset.picked = 'yes';
			});
		});

		const picked = () => page.evaluate(() => document.body.dataset.picked);
		const [x, y] = await middleOf('#one .box');

		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x - 30, y - 20);
		await page.mouse.move(x - 60, y - 40);
		await page.waitForFunction(() => document.querySelector('.diagram').scrollLeft === 60);
		assert.deepEqual(await scrolled(), [60, 40]);
		assert.equal(await first().evaluate((frame) => getComputedStyle(frame).cursor), 'grabbing');
		await page.mouse.up();
		assert.equal(await picked(), undefined);
		await page.waitForFunction(() => !document.querySelector('.dragging'));

		await page.mouse.move(x - 60, y - 40);
		await page.mouse.down();
		await page.mouse.move(x - 58, y - 40);
		await page.mouse.up();
		assert.equal(await picked(), 'yes');
	});

	it('offers to move only what is not all in view', async () => {
		const cursor = () => first().evaluate((frame) => getComputedStyle(frame).cursor);

		await page.mouse.move(300, 490);
		await page.mouse.move(300, 200);
		assert.equal(await cursor(), 'grab');
		await press('Fit all of it');
		assert.equal(await cursor(), 'auto');
	});

	it('moves with the arrow keys', async () => {
		await first().focus();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowDown');
		await page.waitForFunction(() => {
			const { scrollLeft, scrollTop } = document.querySelector('.diagram');

			return scrollLeft > 0 && scrollTop > 0;
		});
	});

	it('goes back to 100% on a double-click beside the boxes, and not on a box', async () => {
		await press('Zoom in');
		await page.mouse.dblclick(...(await middleOf('#one .box')));
		assert.equal(await width(), 1000);
		await page.mouse.dblclick(20, 60);
		assert.equal(await width(), 800);
	});

	it('keeps the point under the pointer in place, also where the frame grows with its drawing', async () => {
		await page.addStyleTag({ content: '.diagram{height:auto}.viewer{margin-top:200px}' });

		const placeIn = ([x, y]) =>
			page.locator('#one').evaluate(
				(item, at) => {
					const { left, top, width: wide, height } = item.getBoundingClientRect();

					return [(at[0] - left) / wide, (at[1] - top) / height];
				},
				[x, y],
			);
		const point = [300, 400];
		const [column, row] = await placeIn(point);

		await page.mouse.move(...point);
		await page.keyboard.down('Control');

		for (let count = 0; count < 4; count += 1) {
			await page.mouse.wheel(0, -40);
		}

		await page.keyboard.up('Control');
		await page.waitForFunction(() => document.querySelector('#one').getBoundingClientRect().width > 1000);

		const [newColumn, newRow] = await placeIn(point);

		assert.ok(Math.hypot(newColumn - column, newRow - row) < 0.01, `from ${row} to ${newRow}`);
	});

	it('zooms with two fingers around the point between them, and lets one finger scroll', async () => {
		const phone = await browser.newPage({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

		try {
			await phone.setContent(PAGE);

			const client = await phone.context().newCDPSession(phone);
			const touch = (type, ...touchPoints) =>
				client.send('Input.dispatchTouchEvent', {
					type,
					touchPoints: touchPoints.map(([x, y], id) => ({ x, y, id })),
				});
			const box = () => phone.locator('#one').boundingBox();
			const { width: was } = await box();

			await touch('touchStart', [150, 150], [250, 150]);
			await touch('touchMove', [125, 150], [275, 150]);
			await touch('touchMove', [100, 150], [300, 150]);
			await touch('touchEnd');
			assert.ok(Math.abs((await box()).width / was - 2) < 0.05, `from ${was} to ${(await box()).width}`);
			assert.equal(await phone.evaluate(() => visualViewport.scale), 1);
			assert.equal(
				await phone
					.locator('.diagram')
					.first()
					.evaluate((frame) => getComputedStyle(frame).touchAction),
				'pan-x pan-y',
			);
		} finally {
			await phone.close();
		}
	});
});
