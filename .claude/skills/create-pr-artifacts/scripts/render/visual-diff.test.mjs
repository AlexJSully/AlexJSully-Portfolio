import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageProblems } from '../lib/core/guard.mjs';
import { renderVisualDiff } from './visual-diff.mjs';

const PR = {
	repo: 'octo/app',
	number: 7,
	title: 'Restyle the form',
	baseRef: 'main',
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
	files: [
		{ path: 'src/a.css', additions: 2, deletions: 1 },
		{ path: 'src/a.ts', additions: 2, deletions: 1 },
	],
};

const IMAGE = 'data:image/webp;base64,AAAA';

/** Builds one captured size, with overrides for the head page. */
function view(size, head = {}, rest = {}) {
	const quiet = { log: { console: [], requests: [], blocked: [] }, steps: [], emails: 0 };

	return {
		size,
		width: 1000,
		height: 500,
		base: IMAGE,
		head: IMAGE,
		regions: [{ x: 100, y: 50, width: 200, height: 100, pixels: 1 }],
		names: ['button "Send"'],
		unstable: 0,
		sides: { base: quiet, head: { ...quiet, ...head } },
		...rest,
	};
}

/** Builds a captured state. */
const state = (views, rest = {}) => ({
	title: 'Contact form',
	summary: 'The button turns green.',
	steps: [],
	views,
	...rest,
});

describe('renderVisualDiff', () => {
	it('can be published, and names the changed element at its place', () => {
		const html = renderVisualDiff(PR, [state([view('desktop'), view('mobile')])]);

		assert.deepEqual(pageProblems(html), []);
		assert.match(html, /style="left:20%;top:10%" title="button &quot;Send&quot;"/);
		assert.match(html, /2 changed regions/);
		assert.match(html, /1 changed pixel in 200×100/);
		assert.ok(html.includes('src/a.css') && !html.includes('src/a.ts'));
	});

	it('puts several states on one page with a choice between them, and embeds each picture once', () => {
		const html = renderVisualDiff(PR, [
			state([view('desktop')]),
			state([view('desktop')], { title: 'Menu <open>' }),
		]);

		assert.match(html, /id="state-1" autocomplete="off" checked>Contact form</);
		assert.match(html, /id="state-2" autocomplete="off">Menu &lt;open&gt;</);
		assert.match(html, /main:has\(#state-2:checked\) \.state:not\(\.state--2\)\{display:none\}/);
		assert.equal(html.match(/<img draggable="false" /g).length, 4);
		assert.equal(html.match(/<img /g).length, 4);
	});

	it('offers no choice when there is one state', () => {
		assert.ok(!renderVisualDiff(PR, [state([view('desktop')])]).includes('id="state-1"'));
	});

	it('outlines no region that is most of the screen, and keeps its pin whole', () => {
		const regions = [{ x: 0, y: 0, width: 1000, height: 400, pixels: 9 }];
		const html = renderVisualDiff(PR, [state([view('desktop', {}, { regions, names: ['page'] })])]);
		const named = renderVisualDiff(PR, [state([view('desktop', {}, { regions, names: ['div "Results"'] })])]);

		assert.match(html, /style="left:4%;top:4%" title="Most of the screen"/);
		assert.match(named, /style="left:4%;top:4%" title="div &quot;Results&quot;"/);
		assert.ok(!html.includes('class="region"') && !named.includes('class="region"'));
	});

	it('says which state started from made-up data', () => {
		const steps = [{ action: 'store', value: 'game=<1>' }];
		const html = renderVisualDiff(PR, [state([view('desktop')], { steps }), state([view('desktop')])]);

		assert.equal(html.match(/made-up saved data \(<code>game<\/code>\)/g).length, 1);
	});

	it('colours a console error that is new or gone, but not one that both commits have', () => {
		const log = { console: [{ level: 'error', text: 'boom', location: '' }], requests: [], blocked: [] };
		const same = view('desktop', { log });

		same.sides.base = same.sides.head;
		assert.match(renderVisualDiff(PR, [state([view('desktop', { log })])]), /chip--red">1 console error, 0 before/);
		assert.match(renderVisualDiff(PR, [state([same])]), /class="chip">1 console error</);

		const fixed = view('desktop');

		fixed.sides.base = { ...fixed.sides.base, log };
		assert.match(renderVisualDiff(PR, [state([fixed])]), /chip--green">0 console errors, 1 before/);
	});

	it('lists failed requests first, and says when the list is cut', () => {
		const requests = Array.from({ length: 30 }, (_, index) => ({
			method: 'GET',
			path: `/${index}`,
			status: index === 29 ? 0 : 200,
			ok: index !== 29,
		}));
		const html = renderVisualDiff(PR, [state([view('desktop', { log: { console: [], requests, blocked: [] } })])]);

		assert.match(
			html,
			/first 25 of 30<\/caption>.*?<tbody><tr><td>head<\/td><td>desktop<\/td><td>GET<\/td><td>\/29<\/td><td>no answer/,
		);
	});

	it('lists the steps of every size', () => {
		const steps = [{ action: 'click', selector: '#menu', on: 'mobile' }];
		const html = renderVisualDiff(PR, [state([view('desktop'), view('mobile')], { steps })]);

		assert.match(html, /<li>Open the page<\/li><li>click #menu \(phone only\)<\/li>/);
	});

	it('says what the pictures leave out', () => {
		const log = { console: [], requests: [], blocked: ['fonts.test', 'fonts.test'] };
		const captured = view('desktop', { log, emails: 2 }, { unstable: 3 });

		captured.sides.base = { ...captured.sides.base, steps: [{ title: 'click #new', status: 'failed' }] };

		const html = renderVisualDiff(PR, [state([captured])]);

		assert.match(html, /missing: fonts\.test\./);
		assert.match(html, /Email addresses are covered/);
		assert.match(html, /change by themselves/);
		assert.match(html, /Contact form: the base commit could not do <code>click #new<\/code>/);
	});
});
