import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { pageProblems } from '../../lib/core/text/guard.mjs';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { assertClear } from '../../test-support/contrast.mjs';
import { APP } from '../../test-support/example-site.mjs';
import { PULL, mainOf } from '../../test-support/pull-request.mjs';
import { describeContract, renderContract } from './contract.mjs';

const at = (name, signature = name) => ({ name, signature, file: 'src/api.ts', lines: [3, 5] });

const RENAMED = {
	notice: 'build',
	where: 'Reading a `guide`',
	find: 'loadOne',
	use: 'loadGuide',
	calls: { before: "loadOne('<a>')", after: "loadGuide('<a>')" },
	affects: 'Code that imports it.',
	action: 'Rename the import.',
	ifNothing: 'The import fails.',
	outcome: { notRun: 'It needs a licence.' },
	what: 'Reads one guide from a folder.',
	before: at('loadOne', 'loadOne(path: string)'),
	after: at('loadGuide', 'loadGuide(path: string)'),
};
const REMOVED = {
	notice: 'silent',
	where: 'Options of `print`',
	find: 'format',
	calls: { before: "print(guide, { format: 'pdf' })", after: 'print(guide)' },
	affects: 'Code that gives a format.',
	action: 'Take the format out.',
	ifNothing: 'It is ignored.',
	outcome: { unchanged: { command: 'node demo/now.mjs' }, edited: { command: 'node demo/edited.mjs' } },
	recorded: {
		before: { text: 'pdf, 3 pages', exit: 0 },
		after: { text: '3 pages', exit: 0 },
		edited: { text: '3 pages', exit: 0 },
		runs: 3,
	},
	what: 'Named the format.',
	before: at('format'),
	stillThere: 'A local value.',
};
const RESULT = {
	notice: 'result',
	impact: 'behaviour',
	where: 'Reading a `guide`',
	find: 'save',
	calls: { before: 'save(guide)' },
	affects: 'Code that shows the size.',
	action: 'Nothing, unless you show the size.',
	ifNothing: 'A size is shown a thousand times too large.',
	outcome: { unchanged: { command: 'node demo/size.mjs' } },
	recorded: { before: { text: '12', exit: 0 }, after: { text: '12288', exit: 0 }, edited: null, runs: 3 },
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

const FILES = ['now', 'edited', 'size'].map((name) => ({ path: `demo/${name}.mjs`, text: `print('${name}');` }));
const RUN = { ...PULL, app: APP, versions: 'Node.js 26.0.0' };

const render = (entries) => renderContract(RUN, { summary: 'Fewer names.', files: FILES, entries });

/** Returns the text between the tags of each match. */
const textsOf = (html, pattern) => [...html.matchAll(pattern)].map(([, text]) => text.replace(/<[^>]+>/g, ''));

describe('describeContract', () => {
	it('counts what a caller has to do, and what is safe', () => {
		assert.equal(describeContract(ALL), 'Breaking: 2 edits in your code, 1 result differs, 1 safe change');
		assert.equal(
			describeContract([RESULT, SAFE, SAFE]),
			'Not breaking: 1 result differs, nothing to edit, 2 safe changes',
		);
	});
});

describe('renderContract', () => {
	it('says how much there is to do, then lists each change once under what it belongs to, and the search', () => {
		const html = render(ALL);

		assert.deepEqual(pageProblems(html), []);
		assert.match(
			html,
			/<h1>Breaking: 2 edits in your code, 1 result differs<\/h1>[\s\S]*<h2>What to change, and what behaves differently<\/h2><\/summary><div class="section-body"><p>No error tells you about 2 of these 3 changes\.<\/p>/,
		);
		assert.match(html, /git grep -nIiE/);
		assert.deepEqual(textsOf(html, /<code class="old[^>]*>(.*?)<\/code>/g), ['format', 'loadOne', 'save']);
		assert.deepEqual(textsOf(html, /<section class="map-use"><h3>(.*?)<\/h3>/g), [
			'Options of print',
			'Reading a guide',
		]);
		assert.match(html, /<\/section><\/div><div class="find-in"><h3>Find these in your code<\/h3>/);
		assert.doesNotMatch(html, /Each change|Back to all changes|This code of a caller/);
	});

	it('shows the code of a caller before and after, and what happens otherwise', () => {
		const html = render([RENAMED]);

		assert.match(html, /<mark>loadOne<\/mark>\(&#39;&lt;a&gt;&#39;\)/);
		assert.match(html, /<mark>loadGuide<\/mark>\(&#39;&lt;a&gt;&#39;\)/);
		assert.match(
			html,
			/If you change nothing:<\/strong> The import fails\..*>Example<\/span><a class="link link--github" href="[^"]*a{40}\/src\/api\.ts#L3-L5"[^>]*>Definition before<\/a><a class="link link--github" href="[^"]*b{40}\/src\/api\.ts#L3-L5"[^>]*>Definition after<\/a>/,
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

	it('answers for a result that differs who it is about, what to do, and what came out', () => {
		const html = render([RESULT]);

		assert.match(html, /<h1>Not breaking: 1 result differs, nothing to edit<\/h1>/);
		assert.match(html, /<h2>What behaves differently<\/h2>/);
		assert.match(html, /Who is affected<\/dt><dd>Code that shows the size\./);
		assert.match(html, /What to do<\/dt><dd>Nothing, unless you show the size\./);
		assert.match(html, />12<[\s\S]*>12288</);
		assert.match(html, /save\(guide\)/);
		assert.doesNotMatch(mainOf(html), /undefined|What to change/);
	});

	it('says what ran and shows its programs only where something was recorded', () => {
		const ran = render([REMOVED]);
		const read = render([RENAMED]);

		assert.match(ran, /Scripts ran the unchanged code of a caller on both commits[^<]*3 times each/);
		assert.match(ran, /3 files added to both commits to record this/);
		assert.match(ran, /recorded for this input alone/);
		assert.doesNotMatch(ran, /Nobody ran the code/);
		assert.match(ran, /and the edited code on the commit after the change, 3 times each/);
		assert.doesNotMatch(render([RESULT]), /edited code/);
		assert.match(read, /Nothing was run\./);
		assert.match(read, /Nobody ran the code before and after\./);
		assert.doesNotMatch(read, /added to both commits/);
		assert.match(render([REMOVED, RENAMED]), /Nobody ran the code before and after for every change\./);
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

		assert.match(html, /<h1>Breaking: 1 edit in your code<\/h1>/);
		assert.match(html, /<h2>What to change<\/h2>[\s\S]*<h2>Nothing to do for these<\/h2>/);
		assert.deepEqual(textsOf(html, /<li><strong>(.*?)<\/strong>/g), [
			'close() has changed.',
			'loadOne is now called loadGuide, and the old name still works.',
		]);
		assert.deepEqual(textsOf(html, /<code class="old[^>]*>(.*?)<\/code>/g), ['format']);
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

		it('says who is affected and what to do without a click, and what comes out with one', async () => {
			await open(1000, 900, ALL);

			const row = page.locator('.change', { hasText: 'format' }).first();
			const closed = await row.innerText();

			assert.match(
				closed,
				/format[\s\S]*Breaking[\s\S]*Stops working, no error[\s\S]*Who is affected[\s\S]*What to do\s+Take the format out\./,
			);
			assert.doesNotMatch(closed, /pdf, 3 pages|If you change nothing|The edit in your code/);

			await row.locator('summary').first().click();
			assert.match(
				await row.innerText(),
				/If you change nothing: It is ignored\.[\s\S]*Before this pull request[\s\S]*pdf, 3 pages[\s\S]*After it, if you change nothing[\s\S]*The same as without the edit\.[\s\S]*The edit in your code/,
			);
			assert.equal(await page.locator('.reviewers:visible').count(), 0);
		});

		it('shows what comes out at once where the page has one change', async () => {
			await open(1000, 900, [REMOVED]);
			assert.match(await page.locator('.change').innerText(), /pdf, 3 pages/);
		});

		it('opens and closes a change by mouse and by keyboard', async () => {
			await open(900, 900, ALL);

			const row = page.locator('.change', { hasText: 'loadOne' });

			await row.locator('summary').first().click();
			assert.equal(await page.locator('.change-body:visible').count(), 1);
			await page.keyboard.press('Enter');
			assert.equal(await page.locator('.change-body:visible').count(), 0);
		});

		it('keeps the definitions for reviewers, which open with everything else', async () => {
			await open(900, 900, ALL);
			await page.getByRole('button', { name: 'Expand all' }).click();
			assert.equal(await page.locator('.reviewers .lines:visible').count(), 3);
		});

		it('selects the whole command by one click or by the Tab key', async () => {
			const selected = () =>
				page.evaluate(() => {
					const { value, selectionStart, selectionEnd } = document.querySelector('.find-in textarea');

					return value.slice(selectionStart, selectionEnd);
				});

			await open(900, 900, ALL);
			await page.locator('.find-in textarea').click();
			assert.equal(await selected(), 'git grep -nIiE -e "load[-_]?One"');

			await open(900, 900, ALL);
			await page.locator('.change>.fold>summary').last().focus();
			await page.keyboard.press('Tab');
			assert.equal(await page.evaluate(() => document.activeElement.localName), 'textarea');
			assert.equal(await selected(), 'git grep -nIiE -e "load[-_]?One"');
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
