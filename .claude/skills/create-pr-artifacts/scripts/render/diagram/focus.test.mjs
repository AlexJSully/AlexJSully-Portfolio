import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import {
	besideStyle,
	focusStyle,
	pickOnClick,
	renderBothSides,
	renderFocus,
	renderJump,
	renderMoves,
	renderVersions,
} from './focus.mjs';

const STEP = {
	type: 'step',
	name: '1. Send <it>',
	nodes: [0, 1],
	edges: { before: [{ index: 3 }], after: [{ index: 4, reversed: true }] },
	html: '<h3>Send</h3>',
};
const PART = {
	type: 'part',
	name: 'API',
	nodes: [0, 1],
	picked: [0],
	edges: { before: [], after: [{ index: 4 }] },
	html: '<h3>API</h3>',
};

describe('focusStyle', () => {
	const style = focusStyle('parts', [STEP, PART]);

	it('lights what a pick is about on the side that has it, and shows its text', () => {
		assert.match(
			style,
			/#parts-0:checked\) :is\(\.n0,\.n1,\.shot--before \.e3,\.shot--after \.e4\)\{--fg:inherit;/,
		);
		assert.match(style, /#parts-1:checked\) \.about--1\{display:grid\}/);
		assert.match(style, /#parts-1:checked\) \.n0 \.outline\{stroke-width:3\}/);
	});

	it('moves the arrows of a step the way the step goes, and only for a reader who allows motion', () => {
		const moving = style.split('\n').filter((line) => line.includes('animation'));

		assert.equal(moving.length, 2);
		assert.ok(moving.every((line) => line.startsWith('@media (prefers-reduced-motion:no-preference)')));
		assert.match(moving[0], /\.e3\{animation:flow \.9s linear infinite\}/);
		assert.match(moving[1], /\.e4\{animation:flow \.9s linear infinite reverse\}/);
	});

	it('says in the bar how many steps there are, and which one is picked', () => {
		const twoSteps = focusStyle('parts', [STEP, STEP, PART]);

		assert.match(twoSteps, /\.viewer:has\(\[name=parts\]\) \.at::before\{content:"2 steps"\}/);
		assert.match(twoSteps, /#parts-1:checked\) \.at::before\{content:"2 of 2"\}/);
		assert.match(style, /\.at::before\{content:"1 step"\}/);
	});
});

describe('besideStyle', () => {
	it('puts the text beside the diagrams only where both of them fit there too', () => {
		assert.match(besideStyle('parts', 900), /@container \(min-width:1284px\)\{\.focus:has\(\[name=parts\]\)/);
		assert.match(besideStyle('parts', 100), /@container \(min-width:1044px\)/);
	});
});

describe('renderMoves', () => {
	it('names what its buttons do, also where only their signs are shown', () => {
		const html = renderMoves();

		assert.match(html, /aria-label="Back one step"[^>]*>‹<span class="word"> Back<\/span>/);
		assert.match(html, /aria-label="Next step"[^>]*><span class="word">Next <\/span>›/);
	});
});

describe('renderFocus', () => {
	const html = renderFocus('parts', [STEP, PART], '<svg></svg>');

	it('offers every pick as one set of radio buttons, with none picked at first', () => {
		assert.equal(html.match(/type="radio" name="parts"/g).length, 3);
		assert.equal(html.match(/ checked/g).length, 1);
		assert.match(html, /id="parts-none" value="none" autocomplete="off" checked/);
		assert.match(
			html,
			/<legend>Steps<\/legend>.*>1\. Send &lt;it&gt;<\/label>.*<legend>Parts<\/legend>.*>API<\/label>/,
		);
	});

	it('names the place of a pick, which its frame shows: the arrow of a step, and the box of a part', () => {
		assert.match(html, /id="parts-0"[^>]* data-place="\.shot--after \.link\.e4"/);
		assert.match(html, /id="parts-1"[^>]* data-place="\.n0"/);
	});
});

describe('renderJump', () => {
	it('opens the sections around the part that it goes to', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();
			const inside = renderFocus('data', [STEP], '<svg></svg>');

			await mountAsGitHub(
				page,
				`<details><summary>All</summary><details><summary>Data</summary><div class="viewer">${inside}</div></details></details>${renderJump('data', 0, 'See it')}`,
			);
			await page.getByRole('button', { name: 'See it' }).click();

			assert.equal(await page.locator('details[open]').count(), 2);
			assert.equal(await page.evaluate(() => document.activeElement.id), 'data-0');
			assert.equal(await page.locator('#data-0').isChecked(), true);
		} finally {
			await browser.close();
		}
	});
});

describe('pickOnClick', () => {
	it('picks a part, and lets go of it on a second click', () => {
		assert.match(pickOnClick('data', 5), /^ onclick="[^"]*data-5[^"]*if\(r\.checked\)[^"]*data-none/);
	});
});

describe('renderBothSides', () => {
	it('shows HTML that is the same once, and any other under the name of its side', () => {
		assert.equal(
			renderBothSides('<b>x</b>', '<b>x</b>'),
			'<div class="versions"><div><h4>Same before and after</h4><b>x</b></div></div>',
		);
		assert.equal(
			renderBothSides('<b>x</b>', '<i>y</i>'),
			'<div class="versions"><div><h4>Before</h4><b>x</b></div><div><h4>After</h4><i>y</i></div></div>',
		);
	});
});

describe('renderVersions', () => {
	it('says once what is the same before and after', () => {
		assert.equal(renderVersions('Sends.', 'Sends.').match(/Sends\./g).length, 1);
		assert.match(renderVersions('Sends.', 'Sends.'), /Same before and after/);
		assert.match(
			renderVersions('Waits.', 'Runs `x`.'),
			/Before<\/h4><p>Waits\.[\s\S]*After<\/h4><p>Runs <code translate="no">x</,
		);
	});
});
