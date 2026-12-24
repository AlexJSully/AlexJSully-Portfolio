import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { pageProblems } from '../lib/core/guard.mjs';
import { openTestBrowser } from '../test-support/browser.mjs';
import { ARCHITECTURE } from '../test-support/forms.mjs';
import { renderArchitecture } from './architecture.mjs';

const PR = {
	repo: 'octo/app',
	number: 7,
	title: 'x',
	baseRef: 'main',
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
};

const DATA = {
	title: 'Search moves to a worker',
	summary: 'The page no longer blocks.',
	before: {
		nodes: [
			{ id: 'a', label: 'Page', kind: 'context' },
			{ id: 'b', label: 'Inline search', kind: 'removed' },
		],
		edges: [{ from: 'a', to: 'b' }],
		points: ['Runs on `main` thread'],
	},
	after: {
		nodes: [
			{ id: 'a', label: 'Page', kind: 'context' },
			{ id: 'b', label: 'Worker', kind: 'new' },
		],
		edges: [{ from: 'a', to: 'b' }],
		points: [],
	},
	walk: [
		{ title: 'Ask', from: 'a', to: 'b', before: 'Waits.', after: 'Goes on.' },
		{ title: 'Answer', from: 'b', to: 'a', before: 'Returns.', after: 'Returns.' },
	],
};

describe('renderArchitecture', () => {
	const html = renderArchitecture(PR, DATA);

	it('can be published', () => assert.deepEqual(pageProblems(html), []));

	it('compares before with after, each with its own arrow heads', () => {
		assert.match(html, /shot--before">.*id="parts-before-tip".*shot--after">.*id="parts-after-tip"/);
		assert.match(html, /value="split" autocomplete="off" checked/);
		assert.match(html, /Runs on <code>main<\/code> thread/);
	});

	it('says what replaced a part, instead of calling it removed while it is still there', () => {
		assert.match(html, /class="mark"[^>]*>Replaced by Worker</);
		assert.match(html, /class="mark"[^>]*>Replaces Inline search</);
		assert.match(html, /Removed or replaced by this PR/);
	});

	it('explains only the kinds in use', () => {
		assert.match(html, /key--removed/);
		assert.ok(!/<span class="key key--changed">/.test(html));
	});

	it('explains terms and shows how data flows only when there are any', () => {
		const full = renderArchitecture(PR, ARCHITECTURE);

		assert.deepEqual(pageProblems(full), []);
		assert.match(full, /<dt>Parser<\/dt><dd>Turns text into data\./);
		assert.match(full, /How the data flows[\s\S]*id="data-before-tip"[\s\S]*~ Renamed/);
		assert.ok(!html.includes('<h2>Terms') && !html.includes('How the data flows'));
	});
});

describe('the page in use', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage();
		await page.setContent(renderArchitecture(PR, ARCHITECTURE));
	});

	after(() => browser.close());

	const shown = (view) => page.locator(`.focus:has([name=${view}]) .about h3:visible`).allTextContents();

	it('explains the part that is clicked, and lets go of it on a second click', async () => {
		const part = page.locator('.focus:has([name=parts]) .shot--after .n0');

		await part.click();
		assert.match((await shown('parts')).join(), /^A /);
		await part.click();
		assert.deepEqual(await shown('parts'), []);
	});

	it('walks forward and back, stops at both ends, and leaves the other diagram alone', async () => {
		const [back, next] = await page.locator('.focus:has([name=data]) .move').all();

		await next.click();
		assert.match((await shown('data')).join(), /Step 1 of 2/);
		await next.click();
		await next.click();
		assert.match((await shown('data')).join(), /Step 2 of 2/);
		await back.click();
		await back.click();
		assert.match((await shown('data')).join(), /Step 1 of 2/);
		assert.deepEqual(await shown('parts'), []);
	});

	it('works from the keyboard', async () => {
		await page.locator('#parts-none').focus();
		await page.keyboard.press('ArrowRight');
		assert.equal((await shown('parts')).length, 1);
	});
});
