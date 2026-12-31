import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { assertClear } from '../../test-support/contrast.mjs';
import { MAKING, PULL, SOURCES } from '../../test-support/pull-request.mjs';
import { renderPage } from '../page/page.mjs';
import { RECORDED } from '../page/sources.mjs';
import { allTerms, isExplained, markTerms, patternOf, renderGlossary, termLine } from './glossary.mjs';
import { SKILL_TERMS } from './skill-terms.mjs';

const term = (name, rest = {}) => ({
	term: name,
	simple: `Like a ${name.length} step walk.`,
	technical: 'Its exact meaning.[^retry]',
	example: 'One of them.',
	...rest,
});
const LIFT = term('Idempotent', {
	also: ['idempotency'],
	simple: 'Pressing a lift button five times calls the lift once.',
});
const RETRY = term('retry', {
	technical: 'A new attempt.[^retry]',
	example: 'See the limit.[^retry]',
});

describe('patternOf', () => {
	it('finds a term in any case, in the plural and in its other forms, but not inside a word', () => {
		const pattern = patternOf(LIFT);

		assert.ok(['an idempotent call', 'Idempotents', 'its idempotency.'].every((text) => pattern.test(text)));
		assert.ok(['nonidempotent', 'idempotently', 'non-idempotent'].every((text) => !pattern.test(text)));
	});

	it('takes the characters of a term as they are', () => {
		assert.ok(patternOf(term('C++')).test('In C++ it is'));
		assert.ok(patternOf(term('R&D')).test('Our R&amp;D team'));
	});

	it('finds an abbreviation only in capitals, and no term in the name of a character', () => {
		const rest = patternOf(term('REST', { also: ['web service'] }));

		assert.ok(['a REST call', 'Web Services'].every((text) => rest.test(text)));
		assert.ok(['the rest of it', 'Rest assured'].every((text) => !rest.test(text)));
		assert.ok(patternOf(term('API')).test('Two APIs'));
		assert.ok(!patternOf(term('AMP', { also: ['amp'] })).test('Tom &amp; Jo'));
		assert.ok(!patternOf(term('39', { also: ['quot'] })).test('It&#39;s &quot;it&quot;'));
	});
});

describe('markTerms', () => {
	it('marks the first use of a term in the text, and names what the page uses', () => {
		const { html, used } = markTerms('<p>A retry, then a retry. Idempotent.</p>', [LIFT, RETRY, term('lease')]);

		assert.equal(html.match(/data-term/g).length, 2);
		assert.match(
			html,
			/<p>A <a class="term" href="#term-retry" data-term aria-haspopup="dialog">retry<\/a>, then a/,
		);
		assert.deepEqual(
			used.map((item) => item.term),
			['Idempotent', 'retry'],
		);
	});

	it('marks nothing in code, controls, headings and labels, and still lists what a heading uses', () => {
		const html =
			'<h2>retry</h2><p><code>lease</code> <a href="#a">retry</a><span class="chip">retry</span></p><svg><text>retry</text></svg>';
		const result = markTerms(html, [RETRY, term('lease')]);

		assert.equal(result.html, html);
		assert.deepEqual(result.used, [RETRY]);
	});

	it('marks a term after a heading that uses it, and keeps an attribute as it is', () => {
		const { html } = markTerms('<h2>retry</h2><img alt="retry"><p title="retry">retry</p>', [RETRY]);

		assert.match(html, /<h2>retry<\/h2><img alt="retry"><p title="retry"><a class="term"/);
	});

	it('takes the longer of two terms that start at one place', () => {
		const { html, used } = markTerms('<p>The merge base.</p>', [term('merge'), term('merge base')]);

		assert.match(html, /The <a class="term" href="#term-merge-base"[^>]*>merge base<\/a>\./);
		assert.equal(html.match(/data-term/g).length, 1);
		assert.equal(used.length, 2);
	});
});

describe('allTerms', () => {
	it('adds the terms of the scripts, unless the data explains one itself', () => {
		const own = term('Commit');

		assert.deepEqual(allTerms(), SKILL_TERMS);
		assert.equal(allTerms([own]).length, SKILL_TERMS.length);
		assert.equal(allTerms([own])[0], own);
	});

	it('keeps a term of the scripts of which the data explains only a word', () => {
		const names = allTerms([term('base')]).map((item) => item.term.toLowerCase());

		assert.ok(names.includes('merge base'));
	});
});

describe('renderGlossary', () => {
	it('lists the terms beside the first of them', () => {
		const html = renderGlossary(PULL, [LIFT, RETRY], SOURCES);

		assert.match(html, /<li><a href="#term-idempotent" data-term aria-current="true">Idempotent<\/a><\/li>/);
		assert.match(html, /<li><a href="#term-retry" data-term>retry<\/a><\/li>/);
		assert.equal(html.match(/<article [^>]* hidden>/g).length, 1);
		assert.match(html, /<span class="muted" role="status">2 terms<\/span>/);
	});

	it('needs neither a list nor a search for one term, and is nothing without any', () => {
		const html = renderGlossary(PULL, [LIFT], SOURCES);

		assert.doesNotMatch(html, /type="search"|<nav|All terms/);
		assert.match(html, /<article /);
		assert.equal(renderGlossary(PULL, []), '');
	});
});

describe('isExplained', () => {
	it('finds a term on a page and in Markdown, and not one that only the text uses', () => {
		assert.equal(isExplained(renderGlossary(PULL, [LIFT]), LIFT), true);
		assert.equal(isExplained(`Terms\n\n${termLine(LIFT)}Pressing a button.`, LIFT), true);
		assert.equal(isExplained('<p>An idempotent call. Idempotent</p>', LIFT), false);
		assert.equal(isExplained(renderGlossary(PULL, [LIFT]), RETRY), false);
	});
});

describe('the glossary in a browser', () => {
	let browser;
	let page;
	const dialog = () => page.getByRole('dialog', { name: 'Glossary' });
	const shown = () => dialog().locator('.entry:visible h3').allTextContents();
	const listed = () => dialog().locator('.terms a:visible').allTextContents();
	const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.textContent);
	const press = (name) => dialog().getByRole('button', { name, exact: true }).click();
	const open = async (options = {}, { terms = [LIFT, RETRY], body = '' } = {}) => {
		await page?.context().close();
		page = await browser.newPage({ viewport: { width: 1000, height: 600 }, ...options });
		page.setDefaultTimeout(5000);
		await mountAsGitHub(
			page,
			renderPage(
				{ ...PULL, sources: SOURCES, terms },
				{
					kind: 'Code tour',
					heading: 'x',
					summary: 'The call is idempotent, and a retry follows.',
					style: '',
					body,
					making: MAKING,
				},
			),
		);
	};

	before(async () => {
		browser = await openTestBrowser();
	});

	beforeEach(() => open());

	after(() => browser.close());

	it('opens at the term that is selected, and closes on Escape with the focus back on it', async () => {
		await page.getByRole('link', { name: 'retry', exact: true }).click();
		assert.equal(await focused(), 'term-retry');
		assert.deepEqual(await shown(), ['retry']);
		assert.equal(await dialog().locator('[aria-current]').textContent(), 'retry');
		await page.keyboard.press('Escape');
		assert.equal(await dialog().isVisible(), false);
		assert.equal(await focused(), 'retry');
	});

	it('goes from term to term in the list, with the focus still there', async () => {
		await page.getByRole('button', { name: 'Glossary' }).click();
		await dialog().getByRole('link', { name: 'retry', exact: true }).focus();
		await page.keyboard.press('Enter');
		assert.deepEqual([await shown(), await focused()], [['retry'], 'retry']);
	});

	it('finds a term by its everyday words and by its technical ones, and shows the first', async () => {
		await page.getByRole('button', { name: 'Glossary' }).click();

		const search = dialog().getByRole('searchbox');

		assert.equal(await search.evaluate((input) => input === document.activeElement), true);
		await search.fill('button LIFT');
		assert.deepEqual([await listed(), await shown()], [['Idempotent'], ['Idempotent']]);
		await search.fill('new attempt');
		assert.deepEqual([await listed(), await shown()], [['retry'], ['retry']]);
		assert.match(await dialog().getByRole('status').first().textContent(), /^1 of \d+ terms$/);
	});

	it('leaves some of the page in view on every side, on a small screen and on a large one', async () => {
		for (const viewport of [
			{ width: 930, height: 815 },
			{ width: 1440, height: 900 },
			{ width: 2560, height: 1300 },
		]) {
			await open({ viewport });
			await page.getByRole('button', { name: 'Glossary' }).click();

			const box = await dialog().boundingBox();
			const content = await page.locator('main').boundingBox();

			assert.ok(box.width <= content.width * 0.9, `${box.width} of ${content.width} at ${viewport.width}`);
			assert.ok(box.height <= viewport.height * 0.85, `${box.height} of ${viewport.height}`);
		}
	});

	it('says when no term holds the words, and gives a way back to all', async () => {
		await page.getByRole('button', { name: 'Glossary' }).click();

		const all = await listed();

		await dialog().getByRole('searchbox').fill('zebra');
		assert.deepEqual(await listed(), []);
		assert.equal(await dialog().getByRole('status').first().textContent(), 'No term holds "zebra".');
		await press('Show all terms');
		assert.deepEqual(await listed(), all);
		assert.equal(
			await dialog()
				.getByRole('searchbox')
				.evaluate((input) => input === document.activeElement),
			true,
		);
	});

	it('leaves an entry where it is when the reader goes from the search to it', async () => {
		await open({ viewport: { width: 1000, height: 320 } });
		await page.getByRole('button', { name: 'Glossary' }).click();
		await dialog().getByRole('searchbox').pressSequentially('retry');

		const entries = dialog().locator('.entries');

		await entries.evaluate((part) => part.scrollTo(0, 60));

		const place = await entries.evaluate((part) => part.scrollTop);

		assert.ok(place > 0);
		await dialog().getByRole('searchbox').blur();
		assert.equal(await entries.evaluate((part) => part.scrollTop), place);
	});

	it('closes the box of a source once an entry scrolls it out of view', async () => {
		await open({ viewport: { width: 1000, height: 320 } });
		await page.getByRole('link', { name: 'retry', exact: true }).click();

		const box = page.locator('#preview');
		const mark = dialog().locator('.entry:visible [data-source]').first();

		await mark.scrollIntoViewIfNeeded();
		await mark.focus();
		await box.waitFor();
		await dialog()
			.locator('.entries')
			.evaluate((part) => {
				part.querySelector('.entry:not([hidden])').style.paddingBottom = '900px';
				part.scrollTo(0, 800);
			});
		await box.waitFor({ state: 'hidden' });
	});

	it('starts with an empty search each time', async () => {
		await page.getByRole('button', { name: 'Glossary' }).click();
		await dialog().getByRole('searchbox').fill('retry');
		await press('Close');
		await page.getByRole('button', { name: 'Glossary' }).click();
		assert.ok((await listed()).length >= 2);
		assert.equal(await dialog().getByRole('searchbox').inputValue(), '');
	});

	it('shows either the list or a term on a phone, and raises no keyboard over them', async () => {
		await open({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
		await page.getByRole('button', { name: 'Glossary' }).tap();
		assert.deepEqual([await shown(), await focused()], [[], 'glossary-title']);

		const link = dialog().getByRole('link', { name: 'retry', exact: true });

		assert.ok((await link.boundingBox()).height >= 44);
		await link.tap();
		assert.deepEqual([await shown(), await listed(), await focused()], [['retry'], [], 'term-retry']);
		await dialog().getByRole('button', { name: 'All terms' }).tap();
		assert.deepEqual([await shown(), await focused()], [[], 'retry']);
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
	});

	it('shows a source above the dialog that names it, and asks before a link that leaves the repository', async () => {
		await page.getByRole('link', { name: 'retry', exact: true }).click();
		await dialog().locator('.entry:visible [data-source]').first().hover();

		const box = page.locator('#preview');

		await box.waitFor();
		assert.match(await box.textContent(), /const LIMIT = 3;/);
		await page.keyboard.press('Escape');
		assert.deepEqual([await box.isVisible(), await dialog().isVisible()], [false, true]);
		await dialog().getByRole('link', { name: 'commit', exact: true }).click();
		await dialog()
			.locator('.reads')
			.getByRole('link', { name: /commit object/ })
			.click();
		assert.equal(await page.getByRole('dialog', { name: 'This link leaves the pull request' }).isVisible(), true);
	});

	it('closes for a source that is on the page behind it, and goes there', async () => {
		await open(
			{},
			{
				terms: [term('lease', { technical: 'One holds it.[^run]' })],
				body: `<p>One lease.</p><section id="${RECORDED}">Recorded</section>`,
			},
		);

		const mark = dialog().locator('.entry:visible [data-source]').first();

		for (const follow of [
			() => mark.click(),
			async () => {
				await mark.hover();
				await page.locator('#preview').getByRole('link').first().click();
			},
		]) {
			await page.getByRole('link', { name: 'lease', exact: true }).click();
			await follow();
			assert.deepEqual([await dialog().isVisible(), await focused()], [false, RECORDED]);
		}
	});

	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(
			renderPage(
				{ ...PULL, sources: SOURCES, terms: [LIFT, RETRY] },
				{
					kind: 'Code tour',
					heading: 'x',
					summary: 'The call is idempotent.',
					style: '',
					body: '',
					making: MAKING,
				},
			),
			async (glossary) => {
				await glossary.getByRole('button', { name: 'Glossary' }).click();
				// What is behind the open glossary is measured with the page.
				await glossary.locator('main').evaluate((main) => main.style.setProperty('visibility', 'hidden'));
			},
		));
});
