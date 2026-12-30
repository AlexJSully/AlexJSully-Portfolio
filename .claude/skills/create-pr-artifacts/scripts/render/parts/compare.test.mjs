import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { openPage } from '../../lib/browser/browser.mjs';
import { openTestBrowser } from '../../test-support/browser.mjs';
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
		await page.setContent(PAGE);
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

describe('stackStyle', () => {
	it('stacks the split under the given width, in one comparison alone', () =>
		assert.match(stackStyle(900, '.wide'), /^@container \(max-width:900px\)\{\.viewer:has\S*\.wide \.panes\{/));
});

describe('renderChoices', () => {
	it('chooses the first option, or the one asked for', () => {
		const chosen = (html) => /value="(\w+)" autocomplete="off" checked/.exec(html)[1];

		assert.equal(chosen(renderChoices('size', 'Size', { small: 'Small', large: 'Large' })), 'small');
		assert.equal(chosen(renderModes('menu', 'split')), 'split');
	});
});
