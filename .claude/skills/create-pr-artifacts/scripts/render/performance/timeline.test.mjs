import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { TIMELINE_STYLE, renderTimeline } from './timeline.mjs';

const SERIES = { name: 'Slowest frames', unit: 'ms', base: [50], head: [17] };

describe('renderTimeline', () => {
	it('draws both commits on the same scales, with the limit of 60 frames a second', () => {
		const trace = {
			base: [
				[0, 16.7],
				[500, 100],
				[1000, 16.7],
			],
			head: [
				[0, 16.7],
				[2000, 16.7],
			],
		};
		const html = renderTimeline({ ...SERIES, trace });

		assert.match(html, /aria-label="Slowest frames over time, before: most 100 ms"/);
		assert.match(html, /<path d="M0\.0 50\.3L150\.0 2\.0L300\.0 50\.3"\/>/);
		assert.match(html, /<path d="M0\.0 50\.3L600\.0 50\.3"\/>/);
		assert.equal(html.match(/<line [^>]*y1="50\.3"/g).length, 2);
		assert.match(html, /<span>2\.0 s<\/span>/);
	});

	it('says the most of each commit so that two that differ do not read as the same', () => {
		const html = renderTimeline({ ...SERIES, trace: { base: [[0, 17.4]], head: [[0, 16.6]] } });

		assert.match(html, /before: most 17\.4 ms"/);
		assert.match(html, /after: most 16\.6 ms"/);
	});

	it('keeps an even run low, and draws no limit for memory', () => {
		const trace = { base: [[0, 16.7]], head: [[100, 16.7]] };

		assert.match(renderTimeline({ ...SERIES, trace }), /M0\.0 30\.9/);
		assert.doesNotMatch(renderTimeline({ ...SERIES, unit: 'bytes', trace }), /<line|Dashed/);
	});

	describe('in a browser', () => {
		const trace = {
			base: [
				[0, 16.7],
				[500, 100],
				[1000, 16.7],
			],
			head: [
				[0, 16.6],
				[480, 33.3],
				[2000, 16.6],
			],
		};
		let browser;
		let page;

		before(async () => {
			browser = await openTestBrowser();
		});

		after(() => browser.close());

		const open = async (options = {}) => {
			page = await browser.newPage({ viewport: { width: 900, height: 400 }, ...options });
			page.setDefaultTimeout(5000);
			await mountAsGitHub(
				page,
				`<style>body{margin:0;width:800px}p{margin:0}${TIMELINE_STYLE}</style>${renderTimeline({ ...SERIES, trace })}`,
			);
		};
		const read = () => page.locator('.read').textContent();
		const at = async (share, row = 0) => {
			const { x, y, width, height } = await page.locator('.plot').nth(row).boundingBox();

			return [x + width * share, y + height / 2];
		};

		it('reads the closest measured point of each commit under the pointer, with its own time', async () => {
			await open();
			assert.match(await read(), /^Point at the chart/);
			assert.equal(await page.locator('.plot i').first().isVisible(), false);
			await page.mouse.move(...(await at(0.27)));
			assert.equal(await read(), 'Before 100 ms at 0.500 s, after 33 ms at 0.480 s');
			await page.mouse.move(...(await at(0.95, 1)));
			assert.equal(await read(), 'Before 17 ms at 1.000 s, after 17 ms at 2.000 s');
			assert.equal(await page.locator('.plot i').first().isVisible(), true);

			const marks = await page
				.locator('.plot')
				.evaluateAll((plots) => plots.map((plot) => plot.style.getPropertyValue('--x')));

			assert.deepEqual(marks, ['50%', '100%']);
		});

		it('goes from one measured time to the next with the arrow keys, and says each to a screen reader', async () => {
			await open();

			const slider = page.getByRole('slider', { name: 'Time in the run, for Slowest frames' });

			await slider.focus();
			await page.keyboard.press('ArrowRight');
			assert.equal(await read(), 'Before 100 ms at 0.500 s, after 33 ms at 0.480 s');
			assert.equal(await slider.inputValue(), '480');
			await page.keyboard.press('End');
			assert.equal(await slider.getAttribute('aria-valuetext'), await read());
			assert.match(await read(), /after 17 ms at 2\.000 s$/);
			await page.keyboard.press('ArrowRight');
			assert.equal(await slider.inputValue(), '2000');
			await page.keyboard.press('Home');
			assert.match(await read(), /^Before 17 ms at 0\.000 s/);
		});

		it('answers a finger that slides over it', async () => {
			await open({ hasTouch: true, isMobile: true });

			const client = await page.context().newCDPSession(page);
			const touch = async (type, share) => {
				const [x, y] = await at(share);

				await client.send('Input.dispatchTouchEvent', { type, touchPoints: share === null ? [] : [{ x, y }] });
			};

			await touch('touchStart', 0.1);
			await touch('touchMove', 0.26);
			assert.equal(await read(), 'Before 100 ms at 0.500 s, after 33 ms at 0.480 s');
		});
	});

	it('draws nothing for a figure that has no course', () => assert.equal(renderTimeline(SERIES), ''));
});
