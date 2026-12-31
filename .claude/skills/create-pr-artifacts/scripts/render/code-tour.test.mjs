import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { openPage } from '../lib/browser/browser.mjs';
import { pageProblems } from '../lib/core/text/guard.mjs';
import { mountAsGitHub, openTestBrowser } from '../test-support/browser.mjs';
import { assertClear } from '../test-support/contrast.mjs';
import { PULL } from '../test-support/pull-request.mjs';
import { renderCodeTour } from './code-tour.mjs';

const STOP = {
	title: 'Query parser',
	file: 'src/parse.ts',
	side: 'head',
	lines: [4, 5],
	note: 'Drops empty terms.',
	excerpt: {
		rows: [
			{ number: 4, text: 'if (a < b) {', changed: true },
			{ number: 5, text: '', changed: false },
		],
		hidden: 0,
	},
};

const FILES = [
	{ path: 'src/parse.ts', additions: 9, deletions: 1, status: 'modified' },
	{ path: 'src/old.ts', additions: 0, deletions: 30, status: 'removed' },
];

const TOUR = {
	summary: 'Adds a search box.',
	verify: [{ title: 'Empty query', detail: 'Returns nothing.', stops: [1] }],
	flow: {
		title: 'Search',
		nodes: [
			{ id: 'a', label: 'Box', shape: 'screen', kind: 'new' },
			{ id: 'b', label: 'Index', shape: 'database', kind: 'context' },
		],
		edges: [{ from: 'a', to: 'b' }],
	},
	stops: [STOP],
};

describe('renderCodeTour', () => {
	const html = renderCodeTour(PULL, TOUR, FILES);

	it('can be published', () => assert.deepEqual(pageProblems(html), []));

	it('names the shapes in its diagram', () => {
		assert.match(html, /<strong>Shapes<\/strong>.*Database.*Screen/);
	});

	it('links a stop to its lines at the head commit and escapes the code', () => {
		assert.ok(html.includes(`href="https://github.com/octo/app/blob/${PULL.headSha}/src/parse.ts#L4-L5"`));
		assert.ok(html.includes('<span class="changed" data-line="4">if (a &lt; b) {</span>'));
	});

	it('sets the names of the shown code as code', () => {
		const excerpt = { rows: [{ number: 4, text: 'hasTerms(query)', changed: true }], hidden: 0 };
		const named = renderCodeTour(
			PULL,
			{ ...TOUR, stops: [{ ...STOP, note: 'hasTerms refuses.', excerpt }] },
			FILES,
		);

		assert.ok(named.includes('<p><code translate="no">hasTerms</code> refuses.</p>'));
	});

	it('links removed code to the base commit', () => {
		const removed = renderCodeTour(PULL, { ...TOUR, stops: [{ ...STOP, side: 'base' }] }, FILES);

		assert.ok(removed.includes(`blob/${PULL.baseSha}/src/parse.ts#L4-L5`));
		assert.match(removed, /Code this PR removes/);
	});

	it('is named after the pull request, says how long the tour is, and has every stop and the diagram open', () => {
		const long = renderCodeTour(PULL, { ...TOUR, stops: [STOP, STOP, STOP] }, FILES);

		assert.match(html, /<h1>Add search<\/h1>[\s\S]*>1 stop</);
		assert.match(long, /<h1>Add search<\/h1>[\s\S]*>3 stops</);
		assert.equal(long.match(/<details class="stop" id="stop-\d" open>/g).length, 3);
		assert.match(long, /<details class="part" open><summary><h2>Search<\/h2><\/summary>/);
	});

	it('leads from each stop to the next, and opens or closes all of them at once', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();
			const open = () => page.locator('.stop[open]').count();

			await mountAsGitHub(page, renderCodeTour(PULL, { ...TOUR, stops: [STOP, STOP, STOP] }, FILES));
			assert.equal(await open(), 3);
			await page.getByRole('button', { name: 'Open or close all' }).click();
			assert.equal(await open(), 0);
			await page.locator('#stop-1 summary').click();
			await page.locator('#stop-1').getByRole('button', { name: 'Next stop' }).click();
			assert.equal(await page.evaluate(() => document.activeElement.parentElement.id), 'stop-2');
			assert.equal(await open(), 2);
			await page.getByRole('button', { name: 'Open or close all' }).click();
			assert.equal(await open(), 3);
			assert.equal(await page.locator('#stop-3').getByRole('button', { name: 'Next stop' }).count(), 0);
			await page.getByRole('button', { name: 'Open or close all' }).click();
			assert.equal(await open(), 0);
		} finally {
			await browser.close();
		}
	});

	it('names the stop that each of its controls belongs to', () => {
		const long = renderCodeTour(PULL, { ...TOUR, stops: [STOP, STOP] }, FILES);

		assert.match(long, /id="done-2">Reviewed<span class="sr">, stop 2<\/span>/);
		assert.match(long, /aria-label="Next stop, 2" data-go="stop-2">Next stop</);
	});

	it('keeps the coloured words of a line on that line', async () => {
		const wanted = [];

		renderCodeTour({ ...PULL, wanted }, TOUR, FILES);

		const { key } = wanted.find(({ text }) => text.startsWith('if (a'));
		const coloured = renderCodeTour({ ...PULL, syntax: { [key]: '0+2keyword' } }, TOUR, FILES);
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();
			const heights = async (shown) => {
				await mountAsGitHub(page, shown);

				return page.locator('[data-line]').evaluateAll((lines) => lines.map((line) => line.offsetHeight));
			};

			assert.match(coloured, /<span class="hl-ke">if<\/span>/);
			assert.deepEqual(await heights(coloured), await heights(html));
		} finally {
			await browser.close();
		}
	});

	it('marks a changed line where the system sets the colours', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage({ forcedColors: 'active' });

			await mountAsGitHub(page, html);

			const [changed, kept] = await page
				.locator('[data-line]')
				.evaluateAll((lines) => lines.map((line) => getComputedStyle(line).borderLeftColor));

			assert.notEqual(changed, kept);
		} finally {
			await browser.close();
		}
	});

	it('takes the reader from a check to its stop', () => {
		assert.match(html, /class="verify"[\s\S]*data-go="stop-1"[\s\S]*id="stop-1"/);
	});

	it('moves the keyboard focus to the stop that its button opens', async () => {
		const browser = await openTestBrowser();
		const { page } = await openPage(browser, { viewport: { width: 900, height: 700 } });

		await mountAsGitHub(page, html);
		await page.locator('button.go').first().press('Enter');

		const focused = await page.evaluate(() => [
			document.activeElement.tagName,
			document.activeElement.parentElement.id,
		]);

		await browser.close();
		assert.deepEqual(focused, ['SUMMARY', 'stop-1']);
	});

	it('counts reviewed stops, and opens a closed stop from its button', async () => {
		const browser = await openTestBrowser();

		const { page } = await openPage(browser, { viewport: { width: 900, height: 700 } });
		const progress = () =>
			page.evaluate(() => {
				const { content, counterReset } = getComputedStyle(document.querySelector('.progress'), '::before');

				return `${counterReset} ${content}`;
			});

		try {
			await mountAsGitHub(page, html);
			assert.match(await progress(), /done 0 .*of 1 reviewed/);
			await page.getByLabel('Reviewed').check();
			assert.match(await progress(), /done 1 /);
			await page.locator('.stop > summary').click();
			assert.equal(await page.getByLabel('Reviewed').isVisible(), false);
			await page.getByRole('button', { name: 'Stop 1', exact: true }).click();
			assert.equal(await page.getByLabel('Reviewed').isVisible(), true);
		} finally {
			await browser.close();
		}
	});

	it('keeps the progress and a button for every stop in view, and leads to a stop that the bar does not cover', async () => {
		const browser = await openTestBrowser();
		const { page } = await openPage(browser, { viewport: { width: 900, height: 700 } });
		const rows = Array.from({ length: 40 }, (_, index) => ({ number: index + 1, text: 'x', changed: false }));
		const stops = ['One', 'Two', 'Three', 'Four'].map((title) => ({
			...STOP,
			title,
			excerpt: { rows, hidden: 0 },
		}));

		try {
			await mountAsGitHub(page, renderCodeTour(PULL, { ...TOUR, stops }, FILES));
			await page.locator('#stop-3').evaluate((stop) => stop.scrollIntoView());

			for (const number of [4, 2]) {
				await page
					.locator('.viewer:has(.stop) .tools')
					.getByRole('button', { name: `Go to stop ${number}` })
					.click();

				const [bar, stop] = await Promise.all(
					['.viewer:has(.stop) .tools', `#stop-${number}`].map((selector) =>
						page.locator(selector).boundingBox(),
					),
				);

				assert.ok(bar.y >= 0 && bar.y < 2, 'the bar is not at the top');
				assert.ok(stop.y >= bar.y + bar.height && stop.y < 120, `stop ${number} is at ${stop.y}`);
			}
		} finally {
			await browser.close();
		}
	});

	it('says what the tour leaves out', () => {
		assert.match(html, /1 of 2 files on the tour/);
		assert.match(
			html,
			new RegExp(`Not on the tour[\\s\\S]*1 changed file[\\s\\S]*blob/${PULL.baseSha}/src/old.ts`),
		);
	});

	it('leaves out the parts that were not given', () => {
		const bare = renderCodeTour(PULL, { ...TOUR, verify: [], flow: null }, [FILES[0]]);

		assert.ok(!bare.includes('What to check'));
		assert.ok(!bare.includes('class="diagram'));
		assert.ok(!bare.includes('Not on the tour'));
	});
});

describe('what stands on the page', () => {
	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(renderCodeTour(PULL, TOUR, FILES)));
});
