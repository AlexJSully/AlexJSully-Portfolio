import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openBrowser } from './browser.mjs';
import { findChanges, measureStillness, slideshowProblem } from './measure-motion.mjs';

const every = (step, length) => Array.from({ length: length / step }, (_, index) => index * step);

describe('findChanges', () => {
	let browser;

	before(async () => {
		browser = await openBrowser();
		assert.ok(browser, 'run `create-pr-artifacts.mjs setup --yes` before these tests');
	});

	after(() => browser?.close());

	it('finds when and where a page changes, and adds small changes up', async () => {
		const size = { width: 1600, height: 1000 };
		const page = await browser.newPage({ viewport: size });
		const frames = [];
		const show = async (at, html) => {
			await page.setContent(`<style>i,b{position:absolute;background:#000}</style>${html}`);
			frames.push({
				at,
				url: `data:image/jpeg;base64,${(await page.screenshot({ type: 'jpeg' })).toString('base64')}`,
			});
		};
		const dot = (left) => `<i style="left:${left}px;top:200px;width:8px;height:8px"></i>`;

		await show(0, '');
		await show(100, dot(100));
		await show(200, dot(100) + dot(120));
		await show(300, dot(100) + dot(120));
		await show(400, '<b style="left:800px;top:500px;width:200px;height:100px"></b>');
		await page.setContent('');

		const changes = await findChanges(page, frames, size);

		assert.deepEqual(
			changes.map(({ at }) => at),
			[200, 400],
		);
		assert.ok(changes[1].x <= 100 && changes[1].x + changes[1].width >= 995);
	});
});

describe('measureStillness and slideshowProblem', () => {
	it('accepts a demo in which something keeps happening', () => {
		const stillness = measureStillness([...every(800, 12_000)], 13_000);

		assert.deepEqual(stillness, { pauses: [], longest: 0, share: 0 });
		assert.equal(slideshowProblem(stillness), null);
	});

	it('lets the end stand still long enough to be read', () => {
		assert.equal(measureStillness(every(500, 5000), 6500).longest, 0);
	});

	it('refuses a long pause, and says where it is', () => {
		const stillness = measureStillness([...every(500, 5000), 9000, 9500, 10_000], 11_000);

		assert.match(slideshowProblem(stillness), /\(seconds 4\.5 to 9\.0\)\. Moving the pointer does not count/);
	});

	it('refuses many short pauses', () => {
		const stillness = measureStillness(every(2000, 20_000), 21_000);

		assert.ok(stillness.longest <= 2000);
		assert.match(slideshowProblem(stillness), /nothing on the page changes for 8\d%/);
	});
});
