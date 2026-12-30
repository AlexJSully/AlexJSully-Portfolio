import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { MAKING, PULL } from '../../test-support/pull-request.mjs';
import { renderPage } from '../page/page.mjs';
import { LINK_STYLE, hueOf, isOutside, leadTo, renderLeave, renderLink, siteStyle } from './link.mjs';

const ICON = 'data:image/png;base64,iVBO';

describe('isOutside', () => {
	it('is false for the repository of the pull request and for a place on the page, and true for all else', () => {
		const inside = ['#sources', 'https://github.com/octo/app', 'https://github.com/Octo/App/issues/3'];
		const outside = [
			'https://github.com/octo/app2/pull/1',
			'https://github.com/octo',
			'https://github.com.evil.example/octo/app/',
			'https://docs.example.com',
			'http://github.com/octo/app/',
		];

		assert.ok(inside.every((href) => !isOutside(href, PULL.repo)));
		assert.ok(outside.every((href) => isOutside(href, PULL.repo)));
	});
});

describe('hueOf', () => {
	it('gives a site one hue everywhere', () => {
		assert.equal(hueOf('www.Example.com'), hueOf('example.com'));
		assert.notEqual(hueOf('example.com'), hueOf('example.org'));
		assert.ok(hueOf('example.com') >= 0 && hueOf('example.com') < 360);
	});
});

describe('leadTo and renderLink', () => {
	it('opens another page in a new tab, and tells it nothing about the reader', () => {
		assert.equal(
			leadTo(PULL, 'https://github.com/octo/app/pull/7'),
			' href="https://github.com/octo/app/pull/7" target="_blank" rel="noopener noreferrer"',
		);
		assert.equal(leadTo(PULL, '#how'), ' href="#how"');
		assert.match(leadTo(PULL, 'https://a.example/?a=1&b="2"'), /\?a=1&amp;b=&quot;2&quot;".* data-outside$/);
	});

	it('gives each place its icon, and marks what leaves the repository', () => {
		const site = { host: 'app.example.com', icon: ICON };

		assert.match(renderLink(PULL, 'https://github.com/octo/app', 'Repository'), /^<a class="link link--github"/);
		assert.match(renderLink(PULL, '#how', 'Below', 'chip'), /^<a class="link link--here chip" href="#how">Below</);
		assert.match(
			renderLink({ ...PULL, site }, 'https://app.example.com/a', 'Site'),
			/^<a class="link link--site".*>Site<small class="outside">external<\/small><\/a>$/,
		);
		assert.match(
			renderLink(PULL, 'https://docs.example.com/a', 'Docs'),
			new RegExp(
				`^<a class="link link--web" style="--hue:${hueOf('docs.example.com')}".* data-outside>Docs<small`,
			),
		);
	});
});

describe('the icons', () => {
	it('are in the page itself, so that no other site learns who reads it', () => {
		const addresses = [...`${LINK_STYLE}${siteStyle({ icon: ICON })}`.matchAll(/url\(([^)]{0,12})/g)];

		assert.ok(addresses.length >= 4);
		assert.ok(addresses.every(([, address]) => address.startsWith('data:image/')));
		assert.equal(siteStyle(null), '');
	});
});

describe('renderLeave', () => {
	it('names the repository that a link leaves', () => {
		assert.match(renderLeave('o/<r>'), /It leads outside o\/&lt;r&gt;\. .* it may be dangerous\./);
	});
});

describe('a link that leaves the repository, in a browser', () => {
	const address = 'https://docs.example.com/retry?a=1';
	let browser;
	let page;
	let asked;

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage({ viewport: { width: 900, height: 700 } });
		page.setDefaultTimeout(5000);
		asked = [];
		await page.context().route('**/*', (route) => {
			asked.push(route.request().url());

			return route.fulfill({ body: 'x' });
		});
		await mountAsGitHub(
			page,
			renderPage(PULL, {
				kind: 'Code tour',
				heading: 'x',
				summary: 'x',
				style: '',
				body: `<p>${renderLink(PULL, address, 'Docs')} ${renderLink(PULL, 'https://github.com/octo/app/pull/7', 'Own')}</p>`,
				making: MAKING,
			}),
		);
	});

	after(() => browser.close());

	it('keeps the icon beside the first words of a link that starts a new line', async () => {
		const narrow = await browser.newPage({ viewport: { width: 300, height: 400 } });
		const long = renderLink(PULL, 'https://github.com/octo/app/pull/7', 'averylongnamewithnobreak');

		await mountAsGitHub(
			narrow,
			`<style>${LINK_STYLE}a{overflow-wrap:anywhere}</style><p style="width:280px;font:14px monospace">Code tour of ${long}</p>`,
		);

		const [icon, words] = await narrow.locator('.link').evaluate((link) => {
			const range = document.createRange();

			range.selectNodeContents(link);

			return [link.getClientRects()[0], [...range.getClientRects()].find(({ width }) => width > 1)].map((box) =>
				Math.round(box.top),
			);
		});

		assert.ok(Math.abs(icon - words) < 4, `the icon is at ${icon}, and the words are at ${words}`);
	});

	it('sets the icon at the height of the words in a row too', async () => {
		const row = await browser.newPage({ viewport: { width: 300, height: 400 } });

		await mountAsGitHub(
			row,
			`<style>${LINK_STYLE}.row{display:flex}</style><div class="row" style="font:14px/2 monospace">${renderLink(PULL, 'https://github.com/octo/app/pull/7', 'Own')}</div>`,
		);

		const [height, top] = await row.locator('.link').evaluate((link) => {
			const { top: place } = getComputedStyle(link, '::before');

			return [link.offsetHeight, Number.parseFloat(place)];
		});

		assert.equal(top, (height - 14) / 2);
	});

	for (const button of ['left', 'middle']) {
		it(`shows its whole address first on a ${button} click, and opens nothing when the reader stays`, async () => {
			await page.getByRole('link', { name: 'Docs' }).click({ button });

			const dialog = page.getByRole('dialog', { name: 'This link leaves the pull request' });

			assert.equal(await dialog.locator('code').textContent(), address);
			assert.equal(await dialog.getByRole('link').textContent(), 'Open docs.example.com');
			await page.keyboard.press('Enter');
			assert.equal(await dialog.isVisible(), false);
			assert.deepEqual([page.context().pages().length, asked], [1, []]);
		});
	}

	it('opens it in a new tab when the reader says so, without a word about this page', async () => {
		await page.getByRole('link', { name: 'Docs' }).click();

		const opened = page.context().waitForEvent('page');

		await page.getByRole('link', { name: 'Open docs.example.com' }).click();

		const other = await opened;

		await other.waitForLoadState();
		assert.equal(other.url(), address);
		assert.deepEqual(await other.evaluate(() => [document.referrer, window.opener]), ['', null]);
		assert.equal(await page.locator('#leave').isVisible(), false);
		await other.close();
	});

	it('asks nothing before a page of the repository', async () => {
		const opened = page.context().waitForEvent('page');

		await page.getByRole('link', { name: 'Own' }).click();

		const other = await opened;

		assert.equal(await page.locator('#leave').isVisible(), false);
		await other.close();
	});
});
