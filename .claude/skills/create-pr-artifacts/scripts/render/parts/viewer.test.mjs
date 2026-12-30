import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openPage } from '../../lib/browser/browser.mjs';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { BAR_HEIGHT, VIEWER_STYLE, renderViewer } from './viewer.mjs';

describe('renderViewer', () => {
	it('keeps its bar on one line at the top while its content is on screen, and lets it go after that', async () => {
		const browser = await openTestBrowser();
		const { page } = await openPage(browser, { viewport: { width: 390, height: 600 } });
		const buttons = Array.from({ length: 20 }, (_, index) => `<button>Stop ${index}</button>`).join('');
		const place = async () => (await page.locator('.tools').boundingBox()).y;

		try {
			await mountAsGitHub(
				page,
				`<!doctype html><style>body{margin:0}${VIEWER_STYLE}</style><main style="overflow:clip">${renderViewer(buttons, '<div style="height:2000px"></div>')}<div style="height:2000px"></div></main>`,
			);
			await page.evaluate(() => scrollTo(0, 1500));
			assert.equal(await place(), 0);
			assert.equal((await page.locator('.tools').boundingBox()).height, BAR_HEIGHT);
			assert.ok(await page.locator('.tools').evaluate((bar) => bar.scrollWidth > bar.clientWidth));
			await page.evaluate(() => scrollTo(0, 2500));
			assert.ok((await place()) < -BAR_HEIGHT);
		} finally {
			await browser.close();
		}
	});
});
