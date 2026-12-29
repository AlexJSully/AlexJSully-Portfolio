import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pageProblems } from '../lib/core/guard.mjs';
import { openTestBrowser } from '../test-support/browser.mjs';
import { AUDIT, MAKING, PULL, SOURCES, mainOf } from '../test-support/pull-request.mjs';
import { DIAGRAM_STYLE } from './diagram.mjs';
import { renderPage } from './page.mjs';

const CONTENT = {
	kind: 'Code tour',
	heading: 'x',
	summary: 'x',
	style: '',
	body: '',
	making: MAKING,
};
const render = (content = {}, pr = {}) => renderPage({ ...PULL, ...pr }, { ...CONTENT, ...content });

describe('renderPage', () => {
	const html = render(
		{
			heading: 'Search <fast>',
			summary: 'Adds `find`.',
			body: '<section class="card">Body</section>',
			notes: ['One thing was `skipped`.'],
		},
		{ madeWith: { model: 'Model <1>', effort: 'high' } },
	);

	it('publishes without a problem and escapes what it is given', () => {
		assert.deepEqual(pageProblems(html), []);
		assert.match(html, /<h1>Search &lt;fast&gt;<\/h1>/);
	});

	it('gives more under the summary only where there is some', () => {
		assert.match(
			render({ detail: 'It `could`.' }),
			/<p class="muted">It <code translate="no">could<\/code>\.<\/p>/,
		);
		assert.doesNotMatch(html, /<h1>.*<\/h1>\n<p>.*<\/p>\n<p class="muted">/);
	});

	it('names the commits and the limits', () => {
		assert.match(html, new RegExp(`compare/${PULL.baseSha}\\.\\.\\.${PULL.headSha}`));
		assert.ok(html.includes(`main@${PULL.baseSha.slice(0, 7)}`));
		assert.match(html, /What this does not show[\s\S]*<code translate="no">skipped<\/code>/);
	});

	it('ends with how it was made, for a page of any kind', () => {
		assert.match(html, /Made with AI by .* using Model &lt;1&gt; \(high thinking effort\)/);
		assert.match(mainOf(html), /<section class="card" id="how">(?:(?!<section)[\s\S])*<\/section>\s*$/);
	});

	it('says that it is a draft until somebody checked it', () => {
		assert.match(
			html,
			/<span class="chip chip--attention"><span class="sign" aria-hidden="true">⚠<\/span>Draft, not checked yet<\/span>/,
		);
		assert.doesNotMatch(render({}, { audit: AUDIT }), /Draft/);
	});

	it('says at the top that it holds made-up data, where there is some', () => {
		const madeUp = render({ making: { ...MAKING, madeUp: ['The answers.'] } });

		assert.match(
			madeUp,
			/<header[\s\S]*<span class="chip chip--made">.*Holds made-up data<\/span><a [^>]*href="#how"[^>]*>What is made up<\/a>[\s\S]*<\/header>/,
		);
		assert.doesNotMatch(html, /Holds made-up data/);
	});

	it('numbers its sources, lists them at the end, and has the box that shows one', () => {
		const cited = render({ summary: 'It retries[^retry].' }, { sources: SOURCES });

		assert.match(cited, /It retries<sup class="cite">/);
		assert.match(
			mainOf(cited),
			/<ol class="sources">.*const LIMIT = 3;.*<\/ol><\/details><\/div><\/details><\/section>\s*$/,
		);
		assert.match(cited, /<div id="preview"/);
	});

	it('numbers what the definitions of its glossary rest on after the sources of its own text', () => {
		const page = render({ summary: 'It retries[^retry]. A commit.' }, { sources: SOURCES });
		const list = /<ol class="sources">(.*?)<\/ol>/s.exec(mainOf(page))[1];

		assert.ok(list.indexOf('const LIMIT = 3;') < list.indexOf('gitglossary'));
		assert.match(
			page,
			/<h4>Read more<\/h4><ul class="reads"><li><a class="link link--web"[^>]* href="https:\/\/git-scm\.com/,
		);
	});

	it('has the style of a diagram in its glossary once, and before its own', () => {
		const summary = 'From the merge base.';
		const own = `${DIAGRAM_STYLE}.own{color:red}`;
		const page = render({ summary, style: own });

		assert.equal(render({ summary }).split(DIAGRAM_STYLE).length, 2);
		assert.equal(page.split(DIAGRAM_STYLE).length, 2);
		assert.ok(page.includes(own));
		assert.ok(!render().includes(DIAGRAM_STYLE));
	});

	it('takes the look of a project, after every other style, and has no trace of one otherwise', () => {
		const colours = { page: '#101418', fg: '#eceef1', accent: '#f4b555' };
		const look = {
			light: null,
			dark: colours,
			radius: null,
			font: null,
			icon: 'data:image/png;base64,iVBO',
			name: 'The <Shop>',
		};
		const own = render({ kind: 'Demo', style: '.own{color:red}' }, { look });

		assert.match(own, /\.own\{color:red\}\n:root\{color-scheme:dark;--page:#101418;/);
		assert.match(
			own,
			/<div class="kicker"><img class="brand" src="data:image\/png;base64,iVBO" alt="">The &lt;Shop&gt; · <button type="button" class="kind"[^>]*>Demo</,
		);
		assert.deepEqual(pageProblems(own), []);
		assert.equal(render({}, { look: null }), render());
		assert.doesNotMatch(render(), /brand|on-accent/);
	});

	it('limits no text by its number of characters, and balances no lines, on a page of any kind', () => {
		const files = readdirSync(import.meta.dirname, { recursive: true }).filter(
			(file) => file.endsWith('.mjs') && !file.endsWith('.test.mjs'),
		);

		for (const file of files) {
			const text = readFileSync(join(import.meta.dirname, file), 'utf8');

			assert.doesNotMatch(text, /max-width:[^;}]*\dch|text-wrap:(?:balance|pretty)/, file);
		}
	});

	it('draws no text under 12 px but the numbers of sources, small text and code included', async (t) => {
		const browser = await openTestBrowser();

		t.after(() => browser.close());

		const page = await browser.newPage();

		await page.setContent(render({ body: '<p>Body <small>small</small> <code>code</code></p>' }));

		for (const tag of ['small', 'code']) {
			const size = await page
				.locator(`main ${tag}`)
				.first()
				.evaluate((item) => Number.parseFloat(getComputedStyle(item).fontSize));

			assert.ok(size >= 12, `<${tag}> is ${size} px`);
		}
	});

	it('marks what is chosen, and fades the rest less, where the system sets the colours', async (t) => {
		const browser = await openTestBrowser();

		t.after(() => browser.close());

		const page = await browser.newPage({ forcedColors: 'active' });
		const choices = ['On', 'Off'].map((name) => {
			const isOn = name === 'On';

			return `<button aria-pressed="${isOn}">${name}</button><a href="#x"${isOn ? ' aria-current="true"' : ''}>${name}</a><label><input type="radio" name="pick"${isOn ? ' checked' : ''}>${name}</label>`;
		});

		await page.setContent(render({ body: `<p class="picked">${choices.join('')}</p>` }));

		const outlines = await page
			.locator('.picked > *')
			.evaluateAll((items) => items.map((item) => getComputedStyle(item).outlineStyle));
		const faded = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--faded'));

		assert.deepEqual(outlines, ['solid', 'solid', 'solid', 'none', 'none', 'none']);
		assert.ok(Number(faded) >= 0.5);
	});

	it('leaves the limits out when there are none', () => {
		assert.ok(!render().includes('does not show'));
	});

	it('reaches nothing in a browser, whatever a handler would try', async (t) => {
		const browser = await openTestBrowser();

		t.after(() => browser.close());

		const page = await browser.newPage();
		const asked = [];
		const refused = [];

		page.on('console', (message) => refused.push(message.text()));
		await page.route('**/*', (route) => {
			asked.push(route.request().url());

			return route.fulfill({ body: 'x' });
		});
		await page.setContent(
			render({
				body: `<button onclick="fetch('https://a.example/').catch(()=>{});new Image().src='https://a.example/b.png'">Try</button>`,
			}),
		);
		await page.getByRole('button', { name: 'Try' }).click();
		await page.waitForTimeout(200);
		assert.deepEqual(asked, []);
		assert.ok(refused.some((text) => /Content Security Policy/.test(text)));
	});
});
