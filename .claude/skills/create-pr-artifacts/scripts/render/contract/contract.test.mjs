import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { pageProblems } from '../../lib/core/text/guard.mjs';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { assertClear } from '../../test-support/contrast.mjs';
import { PULL, mainOf } from '../../test-support/pull-request.mjs';
import { describeContract, renderContract } from './contract.mjs';

const at = (name, signature = name) => ({ name, signature, file: 'src/api.ts', lines: [3, 5] });

const RENAMED = {
	notice: 'build',
	where: 'Reading a `guide`',
	find: 'loadOne',
	use: 'loadGuide',
	calls: { before: "loadOne('<a>')", after: "loadGuide('<a>')" },
	ifNothing: 'The import fails.',
	what: 'Reads one guide from a folder.',
	before: at('loadOne', 'loadOne(path: string)'),
	after: at('loadGuide', 'loadGuide(path: string)'),
};
const REMOVED = {
	notice: 'silent',
	where: 'Options of `print`',
	find: 'format',
	calls: { before: "print(guide, { format: 'pdf' })", after: 'print(guide)' },
	ifNothing: 'It is ignored.',
	what: 'Named the format.',
	before: at('format'),
	stillThere: 'A local value.',
};
const RESULT = {
	notice: 'result',
	where: 'Reading a `guide`',
	find: 'save',
	calls: { before: 'save(guide)' },
	ifNothing: 'A size is shown a thousand times too large.',
	what: 'Writes the guide.',
	before: at('save()'),
	after: at('save()'),
};
const SAFE = {
	notice: 'safe',
	where: 'Reading a `guide`',
	what: 'Closes the file.',
	before: at('close()'),
	after: at('close()'),
};
const ALL = [SAFE, RESULT, RENAMED, REMOVED];

const render = (entries) => renderContract(PULL, { summary: 'Fewer names.', entries });

/** Returns the text between the tags of each match. */
const textsOf = (html, pattern) => [...html.matchAll(pattern)].map(([, text]) => text.replace(/<[^>]+>/g, ''));

describe('describeContract', () => {
	it('counts what a caller has to do, and what is safe', () => {
		assert.equal(describeContract(ALL), '2 edits to look for in your code, 1 result that differs, 1 safe change');
		assert.equal(
			describeContract([RESULT, SAFE, SAFE]),
			'No edits in your code, 1 result that differs, 2 safe changes',
		);
	});
});

describe('renderContract', () => {
	it('says how much there is to do, then lists each change once under what it belongs to, and the search', () => {
		const html = render(ALL);

		assert.deepEqual(pageProblems(html), []);
		assert.match(
			html,
			/<h1>2 edits to look for in your code, 1 result that differs<\/h1>[\s\S]*<h2>What to change<\/h2><\/summary><div class="section-body"><p>1 of these 2 edits shows no error when you miss it\.<\/p>/,
		);
		assert.match(html, /git grep -nIiE/);
		assert.deepEqual(textsOf(html, /<code class="old"[^>]*>(.*?)<\/code>/g), ['format', 'loadOne', 'save']);
		assert.deepEqual(textsOf(html, /<section class="map-use"><h3>(.*?)<\/h3>/g), [
			'Options of print',
			'Reading a guide',
		]);
		assert.match(
			html,
			/<\/section><\/div><details class="fold search"><summary>Find these in your code<\/summary>/,
		);
		assert.doesNotMatch(html, /Each change|Back to all changes|This code of a caller/);
	});

	it('shows the code of a caller before and after, and what happens otherwise', () => {
		const html = render([RENAMED]);

		assert.match(html, /<mark>loadOne<\/mark>\(&#39;&lt;a&gt;&#39;\)/);
		assert.match(html, /<mark>loadGuide<\/mark>\(&#39;&lt;a&gt;&#39;\)/);
		assert.match(
			html,
			/If you change nothing:<\/strong> The import fails\.<\/p>.*>Example<\/span><a class="link link--github" href="[^"]*a{40}\/src\/api\.ts#L3-L5"[^>]*>Definition before<\/a><a class="link link--github" href="[^"]*b{40}\/src\/api\.ts#L3-L5"[^>]*>Definition after<\/a>/,
		);
	});

	it('calls the code of a caller an example, unless a file of the project holds it, and says once what that means', () => {
		const example = />Example<\/span>/g;
		const explained = /<li>Code with the label Example was written for this page/g;
		const real = { ...RENAMED, calls: { ...RENAMED.calls, file: 'src/use.ts' } };
		const html = render([RENAMED, REMOVED]);

		assert.equal(mainOf(html).match(example).length, 2);
		assert.equal(html.match(explained).length, 1);
		assert.doesNotMatch(mainOf(render([real])), example);
		assert.doesNotMatch(render([real]), explained);
		assert.match(render([real]), /b{40}\/src\/use\.ts"[^>]*>From <code translate="no">src\/use\.ts<\/code>/);
	});

	it('shows the call of a result that differs, and no result, because nothing recorded one', () => {
		const html = render([RESULT]);

		assert.match(html, /save\(guide\)/);
		assert.match(html, /A size is shown a thousand times too large\./);
		assert.doesNotMatch(mainOf(html), /undefined|12288/);
	});

	it('proves each change with both definitions, their lines, and where the old name still is', () => {
		const left = Array.from({ length: 7 }, (_, index) => ({ path: `src/${index}.ts`, line: index + 1 }));
		const html = render([{ ...RENAMED, left }, REMOVED]);

		assert.match(html, /<mark>loadGuide<\/mark>\(path: string\)/);
		assert.ok(html.includes(`https://github.com/octo/app/blob/${PULL.baseSha}/src/api.ts#L3-L5`));
		assert.ok(html.includes(`https://github.com/octo/app/blob/${PULL.headSha}/src/api.ts#L3-L5`));
		assert.match(
			html,
			/The word also stands in <code [^>]*>src\/api\.ts<\/code> for something else: A local value\./,
		);
		assert.match(html, /the old name is still in <a [^>]*\/src\/0\.ts#L1-L1"[^>]*>.*, and 2 more files\.</);
		assert.match(render([{ ...RENAMED, left: [] }]), /The old name is nowhere else in this repository/);
		assert.doesNotMatch(render([RENAMED]), /old name/);
	});

	it('names what is safe on one line each, after the edits and outside their list', () => {
		const renamed = { ...RENAMED, notice: 'safe', stillWorks: { file: 'src/api.ts', lines: [9, 9] } };
		const html = render([SAFE, renamed, REMOVED]);

		assert.match(html, /<h1>1 edit to look for in your code<\/h1>/);
		assert.match(html, /<h2>What to change<\/h2>[\s\S]*<h2>Nothing to do for these<\/h2>/);
		assert.deepEqual(textsOf(html, /<li><strong>(.*?)<\/strong>/g), [
			'close() has changed.',
			'loadOne is now called loadGuide, and the old name still works.',
		]);
		assert.deepEqual(textsOf(html, /<code class="old"[^>]*>(.*?)<\/code>/g), ['format']);
	});

	describe('in a browser', () => {
		let browser;
		let page;

		before(async () => {
			browser = await openTestBrowser();
		});

		after(() => browser?.close());

		const open = async (width, height, entries) => {
			await page?.close();
			page = await browser.newPage({ viewport: { width, height } });
			await mountAsGitHub(page, render(entries));
		};

		it('has one closed row for each change, which opens in place by mouse and by keyboard', async () => {
			await open(900, 900, ALL);

			const row = page.locator('.change', { hasText: 'loadOne' });

			assert.equal(await page.locator('.change').count(), 3);
			assert.equal(await page.locator('.change-body:visible').count(), 0);
			await row.locator(':scope>summary').click();
			assert.equal(await page.locator('.change-body:visible').count(), 1);
			assert.match(
				await row.innerText(),
				/^loadOne[\s\S]*loadGuide[\s\S]*Build fails[\s\S]*If you change nothing: The import fails\.[\s\S]*Example[\s\S]*Definition before[\s\S]*Definition after[\s\S]*More for reviewers$/,
			);
			assert.equal(await row.locator('.lines:visible').count(), 1);
			await page.keyboard.press('Enter');
			assert.equal(await page.locator('.change-body:visible').count(), 0);
		});

		it('keeps the definitions for reviewers, which open with everything else', async () => {
			await open(900, 900, ALL);
			await page.getByRole('button', { name: 'Expand all' }).click();
			assert.equal(await page.locator('.change-body:visible').count(), 3);
			assert.equal(await page.locator('.reviewers .lines:visible').count(), 3);
		});

		it('puts the names of all rows under each other, and each row on one line', async () => {
			await open(1100, 900, ALL);

			const rows = await page.locator('.change>summary').evaluateAll((summaries) =>
				summaries.map((row) =>
					[...row.children]
						.filter((cell) => !cell.matches('.sr'))
						.map((cell) => {
							const { left, top, height } = cell.getBoundingClientRect();

							return { left: Math.round(left), middle: top + height / 2 };
						}),
				),
			);
			const starts = rows.map((cells) => cells.map(({ left }) => left));

			assert.equal(new Set(starts.map(String)).size, 1, JSON.stringify(starts));

			for (const cells of rows) {
				const middles = cells.map(({ middle }) => middle);

				assert.ok(Math.max(...middles) - Math.min(...middles) <= 3, JSON.stringify(middles));
			}
		});

		it('selects the whole command with one click', async () => {
			await open(900, 900, ALL);
			await page.getByText('Find these in your code').click();
			await page.locator('.search code').first().click();

			assert.equal(await page.evaluate(() => String(getSelection()).trim()), 'git grep -nIiE -e "load[-_]?One"');
		});

		it('fits a narrow screen', async () => {
			await open(390, 844, ALL);

			await page.getByRole('button', { name: 'Expand all' }).click();
			assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
		});
	});
});

describe('what stands on the page', () => {
	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(render(ALL)));
});
