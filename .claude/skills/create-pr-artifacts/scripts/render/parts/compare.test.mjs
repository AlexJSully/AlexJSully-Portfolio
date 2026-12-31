import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { openPage } from '../../lib/browser/browser.mjs';
import { addStyle, mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { ZOOMABLE, ZOOM_STYLE } from '../diagram/zoom.mjs';
import { compareStyle, renderChoices, renderComparison, renderModes, stackStyle } from './compare.mjs';
import { renderViewer } from './viewer.mjs';

/** A picture with an image in it, because a browser tries to drag an image that is pulled. */
const picture = (colour) =>
	`<img draggable="false" alt="" src="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="${colour}"/></svg>`)}">`;

const COMPARISON = renderComparison({
	label: 'Menu <open>',
	sides: { before: { name: 'Before', picture: picture('red') }, after: { name: 'After', picture: picture('green') } },
	pins: '<button class="pin" style="pointer-events:auto">1</button>',
});

const PAGE = `<!doctype html><style>body{margin:0}main{width:800px}.sr{position:absolute;opacity:0}${compareStyle()}</style><main>${renderViewer(renderModes('menu'), COMPARISON)}</main>`;

describe('renderComparison', () => {
	let browser;
	let page;
	let close;

	/** Opens the comparison in a new tab, because a tab whose page is replaced after a drag ignores the next one. */
	async function open() {
		await close?.();
		({ page, close } = await openPage(browser, { viewport: { width: 900, height: 700 } }));
		await mountAsGitHub(page, PAGE);
	}

	before(async () => {
		browser = await openTestBrowser();
	});

	beforeEach(open);

	after(() => browser?.close());

	/** Returns the middle of the handle on the curtain's line. */
	async function handle() {
		const { x, y, width, height } = await page.locator('.knob').boundingBox();

		return { x: x + width / 2, y: y + height / 2 };
	}

	it('moves the curtain with the mouse, even in one quick pull', async () => {
		const { x, y } = await handle();

		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x - 120, y);
		await page.mouse.move(x - 240, y);
		await page.mouse.up();

		assert.ok(Math.abs((await handle()).x - (x - 240)) < 2);
		assert.equal(await page.locator('.bar--wipe input').inputValue(), '20');
	});

	it('can be grabbed anywhere on the line, and nowhere else', async () => {
		const cursorAt = (left, top) =>
			page.evaluate(([a, b]) => getComputedStyle(document.elementFromPoint(a, b)).cursor, [left, top]);

		for (const above of [180, 0, -180]) {
			await open();

			const { x, y } = await handle();

			await page.mouse.move(x, y - above);
			await page.mouse.down();
			await page.mouse.move(x + 100, y - above);
			await page.mouse.up();
			assert.ok(Math.abs((await handle()).x - (x + 100)) < 2, `${above} pixels above the handle`);
			assert.notEqual(await cursorAt(100, y), 'ew-resize');
		}
	});

	it('keeps the line, the slider and its buttons together', async () => {
		await page.locator('.bar--wipe input').focus();
		await page.keyboard.press('End');
		assert.equal(await page.locator('.grab').inputValue(), '100');
		await page.locator('.bar--wipe button', { hasText: 'After' }).click();
		assert.equal(await page.locator('.grab').inputValue(), '0');
		assert.equal(await page.locator('.bar--wipe input').inputValue(), '0');
	});

	it('says in words where the slider stands, and marks the button that holds', async () => {
		const slider = page.locator('.bar--wipe input');
		const pressed = () => page.locator('.bar--wipe [aria-pressed=true]').allTextContents();

		assert.equal(await slider.getAttribute('aria-valuetext'), '50% before, 50% after');
		assert.deepEqual(await pressed(), ['Half']);

		await page.locator('.bar--wipe button', { hasText: 'Before' }).click();
		assert.equal(await slider.getAttribute('aria-valuetext'), '100% before, 0% after');
		assert.deepEqual(await pressed(), ['Before']);

		await slider.focus();
		await page.keyboard.press('ArrowLeft');
		assert.equal(await slider.getAttribute('aria-valuetext'), '99% before, 1% after');
		assert.deepEqual(await pressed(), []);
	});

	it('puts the pictures side by side, or over each other with a fade', async () => {
		const left = async (selector) => (await page.locator(selector).boundingBox()).x;

		assert.equal(await left('.shot--before'), await left('.shot--after'));

		await page.locator('label', { hasText: 'Split' }).click();
		assert.ok((await left('.shot--after')) > 400);
		assert.equal(await left('.pins'), await left('.shot--after'));
		assert.equal(await page.locator('.handle').isVisible(), false);

		await page.locator('label', { hasText: 'Onion skin' }).click();
		await page.locator('.bar--fade input').fill('20');
		assert.equal(await left('.shot--before'), await left('.shot--after'));
		assert.equal(
			await page.locator('.shot--after').evaluate((element) => getComputedStyle(element).opacity),
			'0.2',
		);
	});

	it('names what is compared', () => assert.match(COMPARISON, /aria-label="Menu &lt;open&gt;"/));
});

describe('a comparison whose frame is taller than its pictures', () => {
	const drawing = '<svg class="drawing" viewBox="0 0 600 300" style="--w:600;display:block"></svg>';
	const zoomable = renderComparison({
		label: 'Parts',
		sides: { before: { name: 'Before', picture: drawing }, after: { name: 'After', picture: drawing } },
		scrolls: true,
	});
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser?.close());

	/** Opens the comparison in a box as tall as `height` asks for, whose drawings have a quarter of their size. */
	async function open(height, width = 800) {
		page = await browser.newPage({ viewport: { width: 900, height: 700 } });
		await mountAsGitHub(
			page,
			`<!doctype html><style>body{margin:0}main{width:${width}px}.sr{position:absolute;opacity:0}.box{display:grid;height:${height}}${compareStyle()}${ZOOM_STYLE}</style><main>${renderViewer('', `<div class="box">${zoomable}</div>`, ZOOMABLE)}</main>`,
		);
	}

	const boxOf = (selector) => page.locator(selector).boundingBox();

	/** Checks that both sides end where the frame ends, and that nothing scrolls for it. */
	async function checkFull() {
		const frame = await boxOf('.compare-view');
		const end = frame.y + frame.height;

		for (const selector of ['.shot--before', '.shot--after']) {
			const { y, height } = await boxOf(selector);

			assert.ok(Math.abs(y + height - end) < 1.5, `${selector} ends at ${y + height}, the frame at ${end}`);
		}

		assert.ok(await page.locator('.compare-view').evaluate((view) => view.scrollHeight <= view.clientHeight));
	}

	it('has sides as tall as the frame after the wheel has made the drawing small', async () => {
		await open('auto');

		const { height } = await boxOf('.compare-view');

		await page.mouse.move(300, 150);
		await page.mouse.move(310, 150);

		for (let count = 0; count < 12; count += 1) {
			await page.mouse.wheel(0, 200);
		}

		await page.waitForFunction(() => {
			const viewer = document.querySelector('.viewer');

			return !viewer.glide && Number(viewer.style.getPropertyValue('--zoom')) === 0.25;
		});
		assert.equal((await boxOf('.compare-view')).height, height);
		await checkFull();
	});

	it('has a frame as tall as what the comparison stands in, and nothing that lays one side over the other', async () => {
		await open('500px');
		await checkFull();

		assert.equal((await boxOf('.compare')).height, 500);
		assert.doesNotMatch(zoomable, /type="range"|class="handle"/);
	});

	it('says at the bottom of the frame that After is below for as long as Before is shown', async () => {
		await open('auto', 380);

		const frame = page.locator('.compare-view');
		const place = () =>
			page.locator('.cue').evaluate((cue) => {
				const [row, view] = [cue, cue.closest('.compare-view')].map((item) => item.getBoundingClientRect());

				return { isShown: row.height > 0, isInView: row.bottom <= view.bottom + 1 && row.top >= view.top };
			});

		await frame.evaluate((element) => {
			element.style.maxHeight = '150px';
			element.style.overflow = 'auto';
			element.scrollTop = 0;
		});
		assert.deepEqual(await place(), { isShown: true, isInView: true });
		await frame.evaluate((element) => {
			element.scrollTop = element.scrollHeight;
		});
		assert.deepEqual(await place(), { isShown: true, isInView: false });
		await open('auto', 800);
		assert.equal((await place()).isShown, false);
	});

	it('says that there is more below until its end is in view, or a reader zooms', async () => {
		await open('200px');

		const cue = page.locator('.more');

		assert.equal(await cue.isVisible(), false);
		await addStyle(page, '.compare{--more:block}.compare-view{overflow:auto;height:180px;flex:none}');
		assert.equal(await cue.isVisible(), true);
		await page.locator('.compare-view').evaluate((view) => view.scrollTo(0, view.scrollHeight));
		await cue.waitFor({ state: 'hidden' });
		await page.locator('.compare-view').evaluate((view) => view.scrollTo(0, 0));
		await cue.waitFor({ state: 'visible' });
		await page.locator('.viewer').evaluate((viewer) => viewer.style.setProperty('--zoom', 1));
		assert.equal(await cue.isVisible(), false);
	});

	it('keeps the second picture of a stacked split right under the first', async () => {
		await open('700px', 500);

		const [first, name] = [await boxOf('.shot--before'), await boxOf('.side-name--after')];

		assert.equal(first.height, (await boxOf('.shot--before .drawing')).height);
		assert.equal(name.y, first.y + first.height);
	});
});

describe('stackStyle', () => {
	it('stacks the split under the given width, in one comparison alone', () =>
		assert.match(stackStyle(900, '.wide'), /^@container \(max-width:900px\)\{\.viewer:is\S*\.wide \.panes\{/));
});

describe('renderChoices', () => {
	it('chooses the first option, or the one asked for', () => {
		const chosen = (html) => /value="(\w+)" autocomplete="off" checked/.exec(html)[1];

		assert.equal(chosen(renderChoices('size', 'Size', { small: 'Small', large: 'Large' })), 'small');
		assert.equal(chosen(renderModes('menu', 'split')), 'split');
	});
});
