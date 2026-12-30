import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { PULL } from '../../test-support/pull-request.mjs';
import { renderPage } from '../page/page.mjs';
import { SECTION_STYLE, renderFold, renderSection } from './section.mjs';

const HTML = renderPage(PULL, {
	kind: 'Code tour',
	heading: 'Parser',
	summary: 'It reads.',
	style: '',
	body: `${renderSection('Figures', `<a href="#deep" id="to-deep">Go</a>${renderFold('Open one', '<p>Shown</p>', { isOpen: true })}${renderFold('Raw output', '<p id="deep" tabindex="-1">Printed</p>')}`, { id: 'figures' })}`,
	making: { ran: ['A script read it.'], commands: ['git diff'] },
});

describe('sections', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser.close());

	const open = async () => {
		page = await browser.newPage({ viewport: { width: 900, height: 700 } });
		page.setDefaultTimeout(5000);
		await mountAsGitHub(page, HTML);
	};
	const isShown = (text) => page.getByText(text, { exact: true }).isVisible();

	it('are open at first, and what a reader only looks up is closed', async () => {
		await open();
		assert.equal(await page.locator('details.part:not([open])').count(), 0);
		assert.deepEqual([await isShown('Shown'), await isShown('Printed')], [true, false]);
	});

	it('are large enough to touch', async () => {
		const touch = await browser.newPage({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

		await mountAsGitHub(touch, HTML);

		const heights = await touch
			.locator('main summary:visible')
			.evaluateAll((all) => all.map((one) => one.offsetHeight));

		assert.ok(heights.length > 2 && heights.every((height) => height >= 44), heights.join());
	});

	it('keep the words of a label together around a code name', async () => {
		const narrow = await browser.newPage({ viewport: { width: 300, height: 400 } });

		await mountAsGitHub(
			narrow,
			`<style>${SECTION_STYLE}</style>${renderFold('Source of <code>bench/run.mjs</code>, written for this measurement', '')}`,
		);
		assert.equal(await narrow.locator('summary').evaluate((label) => label.children.length), 1);
		assert.equal(
			await narrow.locator('summary code').evaluate((name) => {
				const words = document.createRange();

				words.selectNodeContents(name.previousSibling);

				return Math.abs(words.getBoundingClientRect().bottom - name.getBoundingClientRect().bottom) < 6;
			}),
			true,
		);
	});

	it('collapse by their heading, with the keyboard too', async () => {
		await open();
		await page.getByRole('heading', { name: 'Figures' }).click();
		assert.equal(await isShown('Shown'), false);
		await page.keyboard.press('Enter');
		assert.equal(await isShown('Shown'), true);
	});

	it('all collapse and expand with the buttons at the top, and the header stays', async () => {
		await open();
		await page.getByRole('button', { name: 'Collapse all' }).click();
		assert.equal(await page.locator('details.part[open]').count(), 0);
		assert.equal(await isShown('It reads.'), true);
		await page.getByRole('button', { name: 'Expand all' }).click();
		assert.equal(await page.locator('main details:not([open])').count(), 0);
		assert.equal(await isShown('Printed'), true);
	});

	it('open for a link that leads into them', async () => {
		await open();
		await page.locator('#to-deep').click();
		assert.equal(await isShown('Printed'), true);
	});

	it('are all in print', async () => {
		await open();
		await page.getByRole('button', { name: 'Collapse all' }).click();
		await page.emulateMedia({ media: 'print' });

		const height = await page.locator('#deep').evaluate((element) => element.getBoundingClientRect().height);

		assert.ok(height > 0);
	});
});
