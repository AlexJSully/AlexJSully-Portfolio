import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { addStyle, mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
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
		await mountAsGitHub(page, PAGE);
	});

	afterEach(() => page.close());

	const settle = () =>
		page.waitForFunction(() => [...document.querySelectorAll('.viewer')].every(({ glide }) => !glide));
	const width = async (id = 'one') => {
		await settle();

		return Math.round((await page.locator(`#${id}`).boundingBox()).width);
	};
	const press = async (name, place = 0) => {
		await page.getByRole('button', { name }).nth(place).click();
		await settle();
	};
	const first = () => page.locator('.diagram').first();
	const middleOf = async (selector) => {
		const { x, y, width: wide, height } = await page.locator(selector).boundingBox();

		return [x + wide / 2, y + height / 2];
	};

	/** Records what each frame shows of the box in the drawing, from now on. */
	const record = () =>
		page.evaluate(() => {
			window.seen = [];

			const box = document.querySelector('#one .box');
			const look = () => {
				const { x, y, width: wide, height } = box.getBoundingClientRect();

				window.seen.push([wide, x + wide / 2, y + height / 2]);
				requestAnimationFrame(look);
			};

			look();
		});
	const recorded = () => page.evaluate(() => window.seen);
	const largestStep = (frames) =>
		Math.max(...frames.slice(1).map(([wide], index) => Math.abs(Math.log(wide / frames[index][0]))));

	for (const { name, act } of [
		{ name: 'a button', act: () => press('Zoom in') },
		{ name: 'a key', act: () => first().press('-') },
		{ name: 'Fit', act: () => press('Fit all of it, or its width') },
		{
			name: 'the wheel',
			act: async () => {
				await page.mouse.move(300, 200);
				await page.mouse.move(310, 200);
				await page.mouse.wheel(0, -100);
			},
		},
	]) {
		it(`glides to its size with ${name}, a part of the way in each frame`, async () => {
			await record();
			await act();
			await page.waitForFunction(() => window.seen.at(-1)[0] !== window.seen[0][0]);
			await settle();

			const frames = await recorded();
			const all = Math.abs(Math.log(frames.at(-1)[0] / frames[0][0]));
			const sizes = new Set(frames.map(([wide]) => wide));

			assert.ok(sizes.size > 6, `it had ${sizes.size} sizes`);
			assert.ok(largestStep(frames) < all * 0.5, `one frame went ${largestStep(frames) / all} of the way`);
		});
	}

	it('goes on to where all turns of the wheel together lead, and holds the point under the pointer in every frame', async () => {
		await first().evaluate((frame) => frame.scrollTo(120, 80));

		const [x, y] = await middleOf('#one .box');

		await page.mouse.move(x - 5, y);
		await page.mouse.move(x, y);
		await record();

		for (let count = 0; count < 5; count += 1) {
			await page.mouse.wheel(0, -60);
			await page.waitForTimeout(30);
		}

		assert.ok(Math.abs((await width()) - 800 * Math.exp(0.5)) < 3, `it is ${await width()} px wide`);

		const drift = Math.max(...(await recorded()).map(([, left, top]) => Math.hypot(left - x, top - y)));

		assert.ok(drift < 1.5, `it moved by ${drift}`);
	});

	it('goes straight to its size for a reader who asks for less motion', async () => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await record();
		await press('Zoom in');
		await page.waitForFunction(() => window.seen.at(-1)[0] === 50);
		assert.deepEqual([...new Set((await recorded()).map(([wide]) => Math.round(wide)))], [40, 50]);
	});

	it('stops where it is when a drag starts', async () => {
		await press('Zoom in');
		await page.mouse.move(300, 250);
		await page.mouse.down();
		await page
			.getByRole('button', { name: 'Zoom in' })
			.first()
			.evaluate((button) => button.click());
		await page.mouse.move(280, 250);
		await page.mouse.move(270, 250);
		assert.equal(
			await page
				.locator('.viewer')
				.first()
				.evaluate(({ glide }) => glide),
			null,
		);

		const wide = await width();

		await page.mouse.up();
		await page.waitForTimeout(100);
		assert.equal(await width(), wide);
	});

	it('ends a drag whose button was let go outside of the diagram', async () => {
		await press('Zoom in');
		await first().evaluate((frame) => {
			const send = (type, x, buttons) =>
				frame.dispatchEvent(
					new PointerEvent(type, {
						bubbles: true,
						pointerId: 1,
						isPrimary: true,
						button: 0,
						buttons,
						clientX: x,
						clientY: 150,
						screenX: x,
						screenY: 150,
					}),
				);

			frame.scrollTo(100, 0);
			send('pointerdown', 300, 1);
			send('pointermove', 290, 0);
			send('pointermove', 200, 0);
		});
		assert.equal(await first().evaluate((frame) => frame.scrollLeft), 100);
	});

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

	const isTooLarge = () =>
		first().evaluate((frame) => [
			frame.scrollWidth > frame.clientWidth + 1,
			frame.scrollHeight > frame.clientHeight + 1,
		]);

	it('fits all of it, and never more than its own size', async () => {
		await addStyle(page, '.diagram{height:560px}');
		await press('Fit all of it, or its width');
		assert.ok(Math.abs((await width()) - 560) < 6, `it is ${await width()} px wide`);
		assert.deepEqual(await isTooLarge(), [false, false]);
		await addStyle(page, '.diagram{width:1700px;height:900px}');
		await press('Fit all of it, or its width');
		assert.equal(await width(), 800);
	});

	it('fits only the width where no text could be read otherwise, and never goes below what can be read', async () => {
		await press('Fit all of it, or its width');
		assert.ok(Math.abs((await width()) - 600) < 6, `it is ${await width()} px wide`);
		assert.deepEqual(await isTooLarge(), [false, true]);
		await addStyle(page, '.diagram{width:300px}');
		await press('Fit all of it, or its width');
		assert.equal(await width(), 480);
	});

	it('puts both sides where they fit the largest, and back at 100%', async () => {
		await addStyle(
			page,
			'.diagram{width:680px;height:300px}.abreast .diagram{display:flex;align-items:start}.diagram svg{flex:none}',
		);
		await page
			.locator('.diagram')
			.first()
			.evaluate((frame) => {
				frame.querySelectorAll('svg').forEach((svg) => {
					svg.setAttribute('viewBox', '0 0 400 400');
					svg.style.setProperty('--w', 400);
				});
			});
		await press('Fit all of it, or its width');

		const tops = () =>
			page
				.locator('.diagram svg')
				.evaluateAll(([one, two]) => [one, two].map((svg) => svg.getBoundingClientRect().top));
		const [one, two] = await tops();

		assert.equal(one, two);
		assert.ok(Math.abs((await width()) - 300) < 6, `it is ${await width()} px wide`);
		await press('Back to 100%');
		assert.notEqual(...(await tops()));
	});

	it('prints all of a drawing that is zoomed', async () => {
		await page.mouse.move(300, 200);
		await page.mouse.move(310, 210);
		await page.mouse.wheel(0, -300);
		await settle();
		assert.ok((await width()) > 800);
		await page.emulateMedia({ media: 'print' });

		const [frame, inside] = await Promise.all([first(), page.locator('#two')].map((part) => part.boundingBox()));

		assert.ok(inside.width <= 600);
		assert.ok(inside.y + inside.height <= frame.y + frame.height + 1, 'the end of it is cut off');
	});

	it('zooms the diagram that is shown where there is more than one, and does nothing where none is', async () => {
		const show = (...which) =>
			page.evaluate(
				(shown) =>
					document.querySelectorAll('.viewer:first-of-type .diagram').forEach((frame, index) => {
						frame.style.display = shown.includes(index) ? 'block' : 'none';
					}),
				which,
			);

		await first().evaluate((frame) => {
			const other = frame.cloneNode(true);

			other.querySelectorAll('svg').forEach((svg) => svg.setAttribute('id', `${svg.id}-more`));
			frame.after(other);
		});
		await show(1);
		await press('Fit');
		assert.ok((await width('one-more')) < 610);
		await press('100%');
		await show();
		await press('Zoom in');
		await show(0);
		assert.equal(await width(), 800);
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

	const scrolled = () => first().evaluate(({ scrollLeft, scrollTop }) => [scrollLeft, scrollTop]);

	it('zooms on the wheel alone once the pointer moves inside, and keeps the frame as tall as it is', async () => {
		const { height } = await first().boundingBox();

		await page.mouse.move(300, 200);
		await page.mouse.move(310, 200);
		await page.mouse.wheel(0, 100);
		await page.waitForFunction(() => document.querySelector('#one').getBoundingClientRect().width < 700);
		assert.equal((await first().boundingBox()).height, height);
		assert.equal(await page.evaluate(() => scrollY), 0);
	});

	it('lets a page that is already scrolling pass over it, until the wheel rests', async () => {
		await addStyle(page, '.viewer{margin-top:300px}.diagram{height:auto}');
		await page.mouse.move(300, 250);

		for (let count = 0; count < 5; count += 1) {
			await page.mouse.wheel(0, 40);
			await page.waitForTimeout(50);
		}

		await page.waitForFunction(() => scrollY >= 200);
		assert.equal(await width(), 800);
		await page.waitForTimeout(350);
		await page.mouse.wheel(0, 100);
		await page.waitForFunction(() => document.querySelector('#one').getBoundingClientRect().width < 700);
	});

	it('scrolls the page on a new turn of the wheel that has nothing left to zoom', async () => {
		await page.mouse.move(300, 200);
		await page.mouse.move(310, 200);

		// The browser joins turns of the wheel that come within one frame.
		for (let count = 0; count < 14; count += 1) {
			await page.mouse.wheel(0, 100);
			await page.waitForTimeout(40);
		}

		await page.waitForFunction(() => document.querySelector('#one').getBoundingClientRect().width === 200);
		assert.equal(await page.evaluate(() => scrollY), 0);
		await page.waitForTimeout(350);
		await page.mouse.wheel(0, 100);
		await page.waitForFunction(() => scrollY > 0);
	});

	it('leaves room beside it on a wide screen, where the wheel scrolls the page', async () => {
		const left = async () => (await first().boundingBox()).x;

		await page.setViewportSize({ width: 1100, height: 500 });
		assert.equal(await left(), 16);

		await page.mouse.move(8, 150);
		await page.waitForTimeout(400);
		await page.mouse.wheel(0, 100);
		await page.waitForFunction(() => scrollY > 0);
		assert.equal(await width(), 800);

		await page.setViewportSize({ width: 390, height: 500 });
		assert.equal(await left(), 0);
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
		await addStyle(page, '.diagram{height:480px}.diagram svg + svg{display:none}');
		await press('Fit all of it, or its width');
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
		await addStyle(page, '.diagram{height:auto}.viewer{margin-top:200px}');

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
			await mountAsGitHub(phone, PAGE);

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
