import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { pageProblems } from '../lib/core/guard.mjs';
import { openTestBrowser } from '../test-support/browser.mjs';
import { compareSignatures, describeEffects, renderContract } from './contract.mjs';

const PR = {
	repo: 'o/r',
	number: 7,
	title: 'Trim the API',
	baseRef: 'main',
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
	madeWith: { model: 'Model 1' },
};

const at = (name, signature = name) => ({ name, signature, file: 'src/api.ts', lines: [3, 5] });

const RENAMED = {
	effect: 'breaks',
	where: 'Reading a `guide`',
	what: 'Reads one guide from a folder.',
	ifYou: 'call `load`',
	ifNothing: 'The import fails.',
	action: 'Call `loadGuide`.',
	before: at('load', 'load(path: string)'),
	after: at('loadGuide', 'loadGuide(path: string)'),
	calls: { before: "load('<a>')", after: "loadGuide('<a>')" },
};
const REMOVED = {
	effect: 'breaks',
	where: 'Options of `print`',
	what: 'Named the format.',
	ifYou: 'set `format`',
	ifNothing: 'It is ignored.',
	action: 'Leave it out.',
	before: at('format'),
	stillThere: 'A local value.',
};
const SAME = {
	effect: 'differs',
	where: 'Reading a `guide`',
	what: 'Writes the guide.',
	ifYou: 'save a guide',
	ifNothing: 'The file may not be there yet.',
	action: 'Await it.',
	before: at('save()'),
	after: at('save()'),
};
const NEW = { effect: 'safe', where: 'Reading a `guide`', what: 'Closes the file.', after: at('close()') };

const render = (entries) =>
	renderContract(PR, { summary: 'Fewer names.', entries: entries.map((entry) => ({ ...entry })) });

describe('compareSignatures', () => {
	it('marks the words that differ, and no others', () => {
		const marked = (parts) => parts.filter(({ isChanged }) => isChanged).map(({ text }) => text);
		const { before: was, after: now } = compareSignatures('load(path: string, depth?: number)', 'load(path: URL)');

		assert.deepEqual([marked(was), marked(now)], [['string, depth?: number'], ['URL']]);
		assert.equal(was.map(({ text }) => text).join(''), 'load(path: string, depth?: number)');
	});
});

describe('describeEffects', () => {
	it('counts the entries, worst first', () =>
		assert.equal(
			describeEffects([NEW, SAME, RENAMED, REMOVED]),
			'2 break callers, 1 behaves differently, 1 is safe',
		));
});

describe('renderContract', () => {
	it('says first who has to act, then groups the entries by what is used, the worst first', () => {
		const html = render([NEW, SAME, RENAMED, REMOVED]);

		assert.deepEqual(pageProblems(html), []);
		assert.match(html, /<h2>Upgrading needs a change in your code if one of these 2 applies to you<\/h2>/);
		assert.match(html, /<h3>The same code gives another result if this applies to you<\/h3>/);
		assert.match(html, /<button [^>]*>call <code>load<\/code><\/button><\/td><td>Call <code>loadGuide<\/code>\.</);
		assert.deepEqual(
			[...html.matchAll(/<section class="area"><h2>(.*?)<\/h2>/g)].map(([, where]) => where),
			['Reading a <code>guide</code>', 'Options of <code>print</code>', 'Nothing to do for these'],
		);
		assert.deepEqual(
			[...html.matchAll(/<h3>(<code>.*?)<\/h3>/g)].map(([, title]) => title),
			[
				'<code>load</code> is now called <code>loadGuide</code>',
				'<code>save()</code> gives another result',
				'<code>format</code> is gone',
			],
		);
		assert.match(
			html,
			/<li class="entry--safe"><strong><code>close\(\)<\/code> is new\.<\/strong> Closes the file\./,
		);
	});

	it('says what happens and what to do, marks what differs in a call, and folds the definitions', () => {
		const html = render([RENAMED, REMOVED]);

		assert.match(html, /<dt>If you do nothing<\/dt><dd>The import fails\.<\/dd><dt>Do this<\/dt>/);
		assert.match(html, /Your code after<\/figcaption><pre><code><mark>loadGuide<\/mark>\(&#39;&lt;a&gt;&#39;\)/);

		const [, folded] = /<details><summary>For reviewers.*?<\/summary>(.*?)<\/details>/s.exec(html);

		assert.match(folded, /<mark>loadGuide<\/mark>\(path: string\)/);
		assert.ok(folded.includes(`https://github.com/o/r/blob/${PR.baseSha}/src/api.ts#L3-L5`));
		assert.ok(folded.includes(`https://github.com/o/r/blob/${PR.headSha}/src/api.ts#L3-L5`));
		assert.match(html, /The name is still in that file: A local value\./);
	});

	it('shows a signature once when only the result differs, and says when nothing breaks', () => {
		const html = render([SAME]);

		assert.equal(html.match(/data-sign=/g).length, 1);
		assert.match(html, /<h2>Upgrading breaks nothing in your code<\/h2>/);
		assert.doesNotMatch(render([RENAMED]), /breaks nothing/);
		assert.ok(!html.includes('name="effect"'));
	});

	describe('in a browser', () => {
		let browser;
		let page;

		before(async () => {
			browser = await openTestBrowser();
			page = await browser.newPage({ viewport: { width: 900, height: 500 } });
		});

		after(() => browser?.close());

		it('filters the entries with a bar that stays in view', async () => {
			await page.setContent(render([RENAMED, REMOVED, RENAMED, REMOVED, SAME, NEW]));
			await page.locator('.entry').last().scrollIntoViewIfNeeded();

			const { y } = await page.locator('.tools').boundingBox();

			assert.ok(y >= 0 && y < 2, `the bar is at ${y}`);
			await page.locator('label:has([value=differs])').click();
			assert.equal(await page.locator('.entry:visible').count(), 1);
			assert.equal(await page.locator('.tools').isVisible(), true);
			await page.locator('label:has([value=all])').click();
			assert.equal(await page.locator('.entry:visible').count(), 5);
		});

		it('goes from the list to an entry below the bar, also while the filter hides it', async () => {
			await page.setContent(render([RENAMED, REMOVED, RENAMED, REMOVED, SAME, NEW]));
			await page.locator('label:has([value=differs])').click();
			await page.getByRole('button', { name: 'set format' }).last().click();

			const entry = page.locator('#entry-5');

			assert.match(await entry.innerText(), /^format is gone/);
			assert.ok((await entry.boundingBox()).y >= 49, 'the bar covers the entry');
			assert.equal(await entry.evaluate((element) => element === document.activeElement), true);
		});

		it('fits a narrow screen', async () => {
			await page.setViewportSize({ width: 390, height: 844 });
			await page.setContent(render([RENAMED, SAME]));

			assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
		});
	});
});
