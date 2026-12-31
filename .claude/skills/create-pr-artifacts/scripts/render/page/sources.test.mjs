import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { MAKING, PULL, SOURCES } from '../../test-support/pull-request.mjs';
import { inlineCode } from '../text/html.mjs';
import { renderPage } from './page.mjs';
import { RECORDED, numberSources } from './sources.mjs';

const number = (text) => numberSources({ ...PULL, sources: SOURCES }, `<p>${inlineCode(text)}</p>`, SOURCES);

describe('numberSources', () => {
	it('numbers in the order of the page, and a source that is used again keeps its number', () => {
		const { html, list } = number('One[^why]. Two[^retry][^why].');

		assert.deepEqual(
			[...html.matchAll(/aria-label="Source (\d): ([^"]+)"/g)].map(([, place, name]) => `${place} ${name}`),
			['1 Description of #7', '2 src/retry.ts, line 12', '1 Description of #7'],
		);
		assert.equal(list.match(/<li\b/g).length, 2);
		assert.match(
			list,
			/^<details class="fold" id="sources"><summary>2 sources for this change<\/summary>.*id="source-1".*id="source-2"/,
		);
	});

	it('counts the sources of this change apart from those of the general terms', () => {
		const text = inlineCode('a[^why] b[^retry] c[^docs]');
		const { docs, ...own } = SOURCES;
		const title = (sources) =>
			/<summary>([^<]*)</.exec(numberSources({ ...PULL, sources }, text, { docs, ...own }).list)[1];

		assert.equal(title(own), '3 sources: 2 for this change, 1 for general terms');
		assert.equal(title(SOURCES), '3 sources for this change');
	});

	it('ties a number to the words of its source, where it has any', () => {
		const { html } = number('a[^retry] b[^run]');
		const [code, run] = html.match(/<a [^>]*>/g);

		assert.match(code, / aria-describedby="source-1"/);
		assert.doesNotMatch(run, /aria-describedby/);
	});

	it('leads a number to the lines, to what was recorded, or to the list, and marks one that is external', () => {
		const { html } = number('a[^retry]b[^run]c[^none]d[^docs]');
		const [code, run, nothing, site] = html.match(/<a [^>]*>/g);

		assert.match(
			code,
			/href="https:\/\/github\.com\/octo\/app\/blob\/b{40}\/src\/retry\.ts#L12-L12" target="_blank"/,
		);
		assert.match(run, new RegExp(`href="#${RECORDED}"`));
		assert.match(nothing, /href="#source-3"/);
		assert.match(site, / data-outside /);
	});

	it('lists each source with its quoted words and what to know about it', () => {
		const { list } = number('a[^retry][^why][^none]');

		assert.match(list, /<blockquote class="code" translate="no">const LIMIT = 3;<\/blockquote>/);
		assert.match(list, /<span class="muted">The author says this\.<\/span><blockquote>A failed call/);
		assert.match(list, /<span>Search for `retryOnce`<\/span>/);
	});

	it('leaves a mark without a source as it is, because a program can print one', () => {
		const { html, list } = number('One [^a] two[^b][^why] three');

		assert.match(html, /^<p>One \[\^a\] two\[\^b\]<sup class="cite">/);
		assert.match(html, /<\/sup> three<\/p>$/);
		assert.equal(number('No source').list, '');
		assert.ok(list);
	});
});

describe('a source in a browser', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser.close());

	const open = async (options = {}) => {
		page = await browser.newPage({ viewport: { width: 900, height: 600 }, ...options });
		page.setDefaultTimeout(5000);
		await page.context().route('**/*', (route) => route.fulfill({ body: 'x' }));
		await mountAsGitHub(
			page,
			renderPage(
				{ ...PULL, sources: SOURCES },
				{
					kind: 'Code tour',
					heading: 'x',
					summary:
						'It retries[^retry]. It was seen[^run]. It is documented[^docs]. Nothing else does[^none].',
					style: '',
					body: `<p style="height:900px">Tall</p><section id="${RECORDED}">Recorded</section>`,
					making: MAKING,
				},
			),
		);
	};
	const cite = (place) => page.locator('header').getByRole('link', { name: new RegExp(`^Source ${place}:`) });
	const box = () => page.locator('#preview');
	const newTab = async (act) => {
		const opened = page.context().waitForEvent('page');

		await act();

		const other = await opened;

		await other.waitForLoadState();

		const url = other.url();

		await other.close();

		return url;
	};

	describe('with a mouse', () => {
		beforeEach(() => open());

		it('shows its words on hover, keeps them while the pointer is on them, and closes after that', async () => {
			await cite(1).hover();
			await box().waitFor();
			assert.match(await box().textContent(), /src\/retry\.ts, line 12.*const LIMIT = 3;/);
			await box().hover();
			await page.waitForTimeout(400);
			assert.equal(await box().isVisible(), true);
			await page.mouse.move(5, 590);
			await box().waitFor({ state: 'hidden' });
		});

		it('keeps numbers that stand together far enough apart to hit one of them', async () => {
			await page.evaluate(() => {
				const cited = document.querySelector('header .cite');

				cited.append(' ', cited.querySelector('a').cloneNode(true));
			});

			const [first, second] = await page
				.locator('header .cite')
				.first()
				.locator('a')
				.evaluateAll((links) =>
					links.map((link) => {
						const { left, width } = link.getBoundingClientRect();

						return left + width / 2;
					}),
				);

			assert.ok(second - first >= 24, `${second - first} pixels apart`);
		});

		it('closes on Escape while the pointer stays', async () => {
			await cite(1).hover();
			await box().waitFor();
			await page.keyboard.press('Escape');
			assert.equal(await box().isVisible(), false);
		});

		it('opens the lines in a new tab on a click, a middle click, and Ctrl or ⌘ with a click', async () => {
			for (const options of [{}, { button: 'middle' }, { modifiers: ['ControlOrMeta'] }]) {
				assert.match(await newTab(() => cite(1).click(options)), /\/blob\/b{40}\/src\/retry\.ts#L12-L12$/);
			}
		});

		it('goes to what was recorded on this page', async () => {
			await cite(2).click();
			assert.equal(await page.evaluate(() => document.activeElement.id), RECORDED);
			assert.ok((await page.locator(`#${RECORDED}`).boundingBox()).y < 600);
			assert.equal(page.context().pages().length, 1);
		});

		it('stays where it is on a link to a place that the page does not have', async () => {
			const errors = [];

			page.on('pageerror', (error) => errors.push(error.message));
			await page.evaluate(() =>
				document.querySelector('header').insertAdjacentHTML('beforeend', '<a href="#gone">Gone</a>'),
			);
			await page.getByRole('link', { name: 'Gone' }).click();
			assert.deepEqual(errors, []);
		});

		it('asks before an external source opens, on a middle click too, and says external in the box', async () => {
			for (const button of ['left', 'middle']) {
				await cite(3).hover();
				await box().waitFor();
				assert.match(await box().textContent(), /external/);
				await cite(3).click({ button });
				assert.equal(await page.locator('#leave code').textContent(), SOURCES.docs.url);
				await page.keyboard.press('Escape');
			}

			assert.equal(page.context().pages().length, 1);
		});
	});

	describe('with the keyboard', () => {
		beforeEach(() => open());

		it('shows its words on Tab, closes on Escape and on Tab onward, and opens on Enter', async () => {
			await cite(1).focus();
			await page.keyboard.press('Shift+Tab');
			await page.keyboard.press('Tab');
			await box().waitFor();
			assert.match(await box().textContent(), /const LIMIT = 3;/);
			await page.keyboard.press('Escape');
			assert.equal(await box().isVisible(), false);
			await page.keyboard.press('Tab');
			await box().waitFor();
			await page.keyboard.press('Shift+Tab');
			await page.keyboard.press('Escape');
			assert.match(await newTab(() => page.keyboard.press('Enter')), /retry\.ts#L12-L12$/);
		});
	});

	describe('with a finger', () => {
		beforeEach(() => open({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 700 } }));

		it('shows its words on a tap, whose link opens the lines, and closes on a tap elsewhere', async () => {
			await cite(1).tap();
			await box().waitFor();
			assert.equal(page.context().pages().length, 1);

			const link = box().getByRole('link');

			assert.ok((await link.boundingBox()).height >= 44);
			assert.match(await newTab(() => link.tap()), /retry\.ts#L12-L12$/);
			await page.touchscreen.tap(195, 600);
			assert.equal(await box().isVisible(), false);
		});

		it('stays on the screen', async () => {
			await cite(4).tap();
			await box().waitFor();

			const { x, y, width, height } = await box().boundingBox();

			assert.ok(x >= 0 && y >= 0 && x + width <= 390 && y + height <= 700);
		});
	});
});
