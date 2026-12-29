import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageProblems } from '../lib/core/guard.mjs';
import { openTestBrowser } from '../test-support/browser.mjs';
import { MADE_UP, escapeHtml, fileUrl, inlineCode, plural, renderMadeUp, renderPage } from './page.mjs';

const PR = {
	repo: 'octo/app',
	number: 7,
	title: 'Add search',
	baseRef: 'main',
	madeWith: { model: 'Model <1>', effort: 'high' },
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
};

describe('escapeHtml and inlineCode', () => {
	it('escapes markup and quotes, and marks code', () => {
		assert.equal(escapeHtml(`<b a="1">'&`), '&lt;b a=&quot;1&quot;&gt;&#39;&amp;');
		assert.equal(inlineCode('Use `<Banner>` here'), 'Use <code translate="no">&lt;Banner&gt;</code> here');
	});
});

describe('plural', () => {
	it('adds an s for any count but one', () => {
		assert.equal(plural(1, 'file'), '1 file');
		assert.equal(plural(1200, 'file'), '1,200 files');
	});
});

describe('fileUrl', () => {
	it('links to lines at a commit and encodes the path', () => {
		assert.equal(
			fileUrl('octo/app', 'abc', 'src/[id]/a b.ts', [3, 9]),
			'https://github.com/octo/app/blob/abc/src/%5Bid%5D/a%20b.ts#L3-L9',
		);
	});
});

describe('renderMadeUp', () => {
	it('puts the same mark before what is made up, and sets code as code', () => {
		assert.equal(
			renderMadeUp('The answers of `rates`.'),
			`<p class="made-up">${MADE_UP} <span>The answers of <code translate="no">rates</code>.</span></p>`,
		);
	});
});

describe('renderPage', () => {
	const html = renderPage(PR, {
		kind: 'Code tour',
		heading: 'Search <fast>',
		summary: 'Adds `find`.',
		style: '',
		body: '<section class="card">Body</section>',
		notes: ['One thing was `skipped`.'],
	});

	it('publishes without a problem and escapes what it is given', () => {
		assert.deepEqual(pageProblems(html), []);
		assert.match(html, /<h1>Search &lt;fast&gt;<\/h1>/);
	});

	it('gives more under the summary only where there is some', () => {
		const more = renderPage(PR, {
			kind: 'Demo',
			heading: 'x',
			summary: 'x',
			detail: 'It `could`.',
			style: '',
			body: '',
		});

		assert.match(more, /<p class="lede muted">It <code translate="no">could<\/code>\.<\/p>/);
		assert.ok(!html.includes('lede muted'));
	});

	it('names the commits and the limits', () => {
		assert.match(html, new RegExp(`compare/${PR.baseSha}\\.\\.\\.${PR.headSha}`));
		assert.ok(html.includes(`main@${PR.baseSha.slice(0, 7)}`));
		assert.match(html, /What this does not show[\s\S]*<code translate="no">skipped<\/code>/);
	});

	it('ends with how it was made', () => {
		assert.match(html, /<footer><p>Made with AI by .* using Model &lt;1&gt; \(high thinking effort\)/);
		assert.match(
			html,
			new RegExp(`<p>Made for commit ${PR.headSha}\\. A later push needs a new one\\.</p></footer>`),
		);
	});

	it('takes the look of a project, after every other style, and has no trace of one otherwise', () => {
		const content = { kind: 'Demo', heading: 'x', summary: 'x', style: '.own{color:red}', body: '' };
		const colours = { page: '#101418', fg: '#eceef1', accent: '#f4b555' };
		const look = {
			light: null,
			dark: colours,
			radius: null,
			font: null,
			icon: 'data:image/png;base64,iVBO',
			name: 'The <Shop>',
		};
		const own = renderPage({ ...PR, look }, content);

		assert.match(own, /\.own\{color:red\}\n:root\{color-scheme:dark;--page:#101418;/);
		assert.match(
			own,
			/<p class="kicker"><img class="brand" src="data:image\/png;base64,iVBO" alt="">The &lt;Shop&gt; · Demo/,
		);
		assert.deepEqual(pageProblems(own), []);
		assert.equal(renderPage({ ...PR, look: null }, content), renderPage(PR, content));
		assert.doesNotMatch(renderPage(PR, content), /brand|on-accent/);
	});

	it('draws no text under 12 px, small text and code included', async (t) => {
		const browser = await openTestBrowser();

		t.after(() => browser.close());

		const page = await browser.newPage();

		await page.setContent(
			renderPage(PR, {
				kind: 'Demo',
				heading: 'x',
				summary: 'x',
				style: '',
				body: '<p>Body <small>small</small> <code>code</code></p>',
			}),
		);

		for (const tag of ['small', 'code']) {
			const size = await page
				.locator(`main ${tag}`)
				.first()
				.evaluate((item) => Number.parseFloat(getComputedStyle(item).fontSize));

			assert.ok(size >= 12, `<${tag}> is ${size} px`);
		}
	});

	it('leaves the limits out when there are none', () => {
		assert.ok(
			!renderPage(PR, { kind: 'Demo', heading: 'x', summary: 'x', style: '', body: '' }).includes(
				'does not show',
			),
		);
	});
});
