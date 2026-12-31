import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { PULL } from '../../test-support/pull-request.mjs';
import { renderPage } from '../page/page.mjs';

const HTML = renderPage(
	{ ...PULL, chosen: 'It changes `parse`.' },
	{
		kind: 'Performance',
		heading: 'Parser',
		summary: 'It reads.',
		style: '.dot{position:absolute;right:0;bottom:0;width:12px;height:12px}',
		body: '<div style="position:fixed;inset:300px 40px 40px 300px"><i class="dot" data-tip="Before, run 1 of 3: 50 ms"></i></div>',
		making: { ran: ['A script read it.'] },
	},
);

describe('the box beside something', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser.close());

	const open = async (options = {}) => {
		page = await browser.newPage({ viewport: { width: 700, height: 600 }, ...options });
		page.setDefaultTimeout(5000);
		await mountAsGitHub(page, HTML);
	};
	const box = () => page.locator('#preview');
	const kind = () => page.getByRole('button', { name: 'Performance' });

	it('gives the figure of a mark at once, inside the window', async () => {
		await open();
		await page.locator('.dot').hover();
		assert.equal(await box().textContent(), 'Before, run 1 of 3: 50 ms');

		const { x, y, width, height } = await box().boundingBox();

		assert.ok(x >= 0 && y >= 0 && x + width <= 700 && y + height <= 600);
		await page.mouse.move(5, 5);
		await box().waitFor({ state: 'hidden' });
	});

	it('says what an artifact is and why it was made, for a pointer and for the keyboard', async () => {
		await open();
		await kind().hover();
		assert.match(await box().textContent(), /^Compares measured time .*Why this one: It changes parse\.$/);
		await page.keyboard.press('Escape');
		assert.equal(await box().isVisible(), false);
		await page.mouse.move(690, 100);
		await kind().focus();
		await page.keyboard.press('Shift');
		assert.equal(await box().isVisible(), true);
		await page.keyboard.press('Tab');
		await box().waitFor({ state: 'hidden' });
	});

	it('stays beside what it explains while the page scrolls, and closes once that is out of view', async () => {
		await open();
		await page.evaluate(() =>
			document.body.append(Object.assign(document.createElement('div'), { style: 'height:3000px' })),
		);
		await kind().focus();

		const gap = async () => (await box().boundingBox()).y - (await kind().boundingBox()).y;
		const scroll = (top) =>
			page.evaluate(
				(place) =>
					new Promise((done) => {
						addEventListener('scroll', () => requestAnimationFrame(done), { once: true });
						scrollTo(0, place);
					}),
				top,
			);
		const before = await gap();

		await scroll(10);
		assert.equal(await gap(), before);
		await scroll(1500);
		assert.equal(await box().isVisible(), false);
	});

	it('opens on a tap, and closes on a tap elsewhere', async () => {
		await open({ hasTouch: true, isMobile: true });
		await kind().tap();
		assert.equal(await box().isVisible(), true);
		// The box covers the start of the sentence, and its end stays free.
		await page.getByText('It reads.').tap({ position: { x: 600, y: 10 } });
		assert.equal(await box().isVisible(), false);
		await page.locator('.dot').tap();
		assert.match(await box().textContent(), /50 ms/);
		await page.evaluate(() =>
			document.body.append(
				Object.assign(document.createElement('div'), {
					id: 'beside',
					style: 'position:fixed;left:0;bottom:0;width:90px;height:90px',
				}),
			),
		);
		await page.locator('#beside').tap();
		assert.equal(await box().isVisible(), false);
	});
});
