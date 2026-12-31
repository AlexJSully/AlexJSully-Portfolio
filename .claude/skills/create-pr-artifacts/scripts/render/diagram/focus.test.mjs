import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import {
	FOCUS_STYLE,
	fitStyle,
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
	const style = focusStyle('parts', [[STEP, PART]]);

	it('lights what a pick is about on the side that has it, and shows its text', () => {
		assert.match(
			style,
			/#parts-0:checked\) :is\(\.n0,\.n1,\.shot--before \.e3,\.shot--after \.e4\)\{--fg:inherit;/,
		);
		assert.match(style, /#parts-1:checked\) \.about--1\{display:grid\}/);
		assert.match(style, /#parts-1:checked\) \.n0 \.outline\{stroke-width:3\}/);
	});

	it('moves the arrows of a step three times the way the step goes, in their own colour, and only for a reader who allows motion', () => {
		const moving = style.split('\n').filter((line) => line.includes('animation'));

		assert.equal(moving.length, 2);
		assert.ok(moving.every((line) => line.startsWith('@media (prefers-reduced-motion:no-preference)')));
		assert.match(moving[0], /\.e3\{animation:flow \.9s linear 3\}/);
		assert.match(moving[1], /\.e4\{animation:flow \.9s linear 3 reverse\}/);
	});

	it('says in the bar how many steps there are, and which one is picked', () => {
		const twoSteps = focusStyle('parts', [[STEP, STEP, PART]]);

		assert.match(twoSteps, /\.viewer:has\(\[name=parts\]\) \.at::before\{content:"2 steps"\}/);
		assert.match(twoSteps, /#parts-1:checked\) \.at::before\{content:"2 of 2"\}/);
		assert.match(style, /\.at::before\{content:"1 step"\}/);
	});

	it('says with more than one scene which one it is, and numbers the picks of all in one row', () => {
		const scenes = focusStyle('data', [
			[STEP, PART],
			[STEP, STEP, PART],
		]);

		assert.match(scenes, /\.of--data-1:checked\) \.at::before\{content:"Record 2 of 2"\}/);
		assert.match(scenes, /#data-3:checked\) \.at::before\{content:"Record 2 of 2, step 2 of 2"\}/);
	});

	it('sends what a record does along the arrow of a step, but not against it', () => {
		assert.match(
			style,
			/#parts-0:checked\) \.shot--before \.token\.e3\{visibility:visible;--travel:travel;--arrive:arrive\}/,
		);
		assert.ok(!style.includes('.token.e4'));
	});
});

describe('fitStyle', () => {
	it('puts the text beside the diagrams only where both of them fit there at their own size', () => {
		assert.match(
			fitStyle('parts', { width: 420, height: 500 }, 60),
			/@container \(min-width:1284px\)\{\.focus:has\(\[name=parts\]\)/,
		);
		assert.match(fitStyle('parts', { width: 20, height: 500 }, 60), /@container \(min-width:1044px\)/);
	});

	it('puts it beside diagrams that are above each other where one of them fits there too', () => {
		assert.match(
			fitStyle('data', { width: 1200, height: 500 }, 60),
			/@container \(min-width:1644px\) and \(max-width:1893px\),\(min-width:2844px\)\{/,
		);
	});

	it('makes the diagrams smaller step by step, to three quarters of their size, and then stacks them', () => {
		const css = fitStyle('parts', { width: 420, height: 500 }, 60);
		const steps = [...css.matchAll(/\(max-width:(\d+)px\)\{[^{]*\.drawing\{--fit-w:([\d.]+)/g)].map(([, ...step]) =>
			step.join(' at '),
		);

		assert.deepEqual(steps, ['899 at 0.95', '857 at 0.9', '815 at 0.85', '773 at 0.8', '731 at 0.75', '689 at 1']);
	});
});

describe('renderMoves', () => {
	it('names what its buttons do, also where only their signs are shown', () => {
		const html = renderMoves();

		assert.match(html, /aria-label="Back one step" aria-disabled="true"[^>]*>‹<span class="word"> Back<\/span>/);
		assert.match(html, /aria-label="Next step" onclick[^>]*><span class="word">Next <\/span>›/);
	});
});

describe('renderFocus', () => {
	const html = renderFocus('parts', [{ picks: [STEP, PART], comparison: '<svg></svg>' }]);

	it('offers every pick as one set of radio buttons, with none picked at first', () => {
		assert.equal(html.match(/type="radio" name="parts"/g).length, 3);
		assert.equal(html.match(/ checked/g).length, 1);
		assert.match(html, /id="parts-none" value="none" autocomplete="off" data-stop="0" checked/);
		assert.match(
			html,
			/<legend>Steps<\/legend>.*>1\. Send &lt;it&gt;<\/label>.*<summary>Parts \(1\)<\/summary>.*<legend class="sr">Parts<\/legend>.*>API<\/label>/,
		);
	});

	it('names the place of a pick, which its frame shows: the arrow of a step with its end, and the box of a part', () => {
		assert.match(html, /id="parts-0"[^>]* data-place="\.shot--after \.link\.e4" data-to="\.shot--after \.n1"/);
		assert.match(html, /id="parts-1"[^>]* data-place="\.n0">/);
	});

	it('has the text about a pick ahead of the diagrams, for the keyboard as on the page', () => {
		assert.match(html, /aria-label="Details">[\s\S]*<svg>[\s\S]*<legend>Steps/);
	});

	it('asks for no step where there is none', () => {
		assert.match(renderFocus('parts', [{ picks: [PART], comparison: '' }]), /<p class="muted">Select a part, here/);
	});
});

describe('renderFocus with more than one scene', () => {
	const sceneOf = (name) => ({
		picks: [{ ...STEP, name: `Send ${name}` }, PART],
		comparison: `<div class="compare-view"><svg class="shot--after"><g class="box n0"/><g class="box n1"/><path class="link e4"/></svg>${name}</div>`,
		start: `<h3>${name}</h3>`,
		label: name,
	});
	const scenes = ['one', 'two'].map(sceneOf);
	const styles = focusStyle(
		'data',
		scenes.map(({ picks }) => picks),
	);
	const html = `<style>${FOCUS_STYLE}${styles}</style><div class="viewer">${renderMoves()}${renderFocus('data', scenes)}</div>`;

	it('goes from the steps of one to the next one and back, and shows that one alone', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();
			const seen = async () => [
				await page.locator('input:checked').getAttribute('id'),
				await page.locator('.compare-view:visible').innerText(),
				await page.locator('.about:visible h3').innerText(),
			];
			const path = [
				['data-none', 'one', 'one'],
				['data-0', 'one', 'Send'],
				['data-none-1', 'two', 'two'],
				['data-2', 'two', 'Send'],
			];

			await mountAsGitHub(page, html);

			assert.deepEqual(await seen(), path[0]);

			for (const stop of path.slice(1)) {
				await page.getByRole('button', { name: 'Next step' }).click();
				assert.deepEqual(await seen(), stop);
			}

			// A button that leads nowhere can still be reached and pressed.
			await page.getByRole('button', { name: 'Next step', disabled: true }).press('Enter');
			assert.deepEqual(await seen(), path.at(-1));

			for (const stop of path.toReversed().slice(1)) {
				await page.getByRole('button', { name: 'Back one step' }).click();
				assert.deepEqual(await seen(), stop);
			}

			await page.locator('label:has(#data-3)').evaluate((label) => label.click());
			await page.locator('#data-none-1').evaluate((radio) => radio.click());
			await page.locator('#data-3').evaluate((radio) => radio.click());
			await page.getByRole('button', { name: 'Back one step' }).click();
			assert.deepEqual(await seen(), path[2]);
		} finally {
			await browser.close();
		}
	});

	it('names each one in the choice of records, and the steps of each', () => {
		assert.match(html, /<legend>Records<\/legend>.*data-none".*>one<.*data-none-1".*>two</);
		assert.match(html, /<legend>Steps of record 2<\/legend>/);
		assert.match(html, /data-place="\.scene--1 \.n0"/);
	});
});

describe('renderJump', () => {
	it('opens the sections around the part that it goes to', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();
			const inside = renderFocus('data', [{ picks: [STEP], comparison: '<svg></svg>' }]);

			await mountAsGitHub(
				page,
				`<details><summary>All</summary><details><summary>Data</summary><div class="viewer"><input type="radio" name="show-data" value="diagram"><input type="radio" name="show-data" value="text" checked>${inside}</div></details></details>${renderJump('data', 0, 'See it')}`,
			);
			await page.getByRole('button', { name: 'See it' }).click();

			assert.equal(await page.locator('details[open]').count(), 2);
			assert.equal(await page.evaluate(() => document.activeElement.id), 'data-0');
			assert.equal(await page.locator('#data-0').isChecked(), true);
			assert.equal(await page.locator('[value=diagram]').isChecked(), true);
		} finally {
			await browser.close();
		}
	});
});

describe('pickOnClick', () => {
	it('picks a part, and lets go of it on a second click', () => {
		assert.match(pickOnClick('data', 5), /^ onclick="[^"]*data-5[^"]*if\(r\.checked\)[^"]*data-none&#39;/);
		assert.match(pickOnClick('data', 5, 2), /data-none-2&#39;/);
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
