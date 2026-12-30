import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { STANDARD_PROPERTIES } from '../colours/palette.mjs';
import { DIAGRAM_STYLE } from '../diagram/diagram.mjs';
import { VIEWER_STYLE } from '../parts/viewer.mjs';
import { IDEA_STYLE, renderIdea } from './idea.mjs';

const IDEA = {
	title: 'A <queue>',
	nodes: [
		{ id: 'shop', label: 'Shop', shape: 'screen' },
		{ id: 'queue', label: 'Orders', shape: 'queue', sample: ['order 41', 'order 42'] },
		{ id: 'worker', label: 'Worker', shape: 'process' },
		{ id: 'dead', label: 'Dead letters', shape: 'queue', detail: 'Holds what failed too often' },
	],
	edges: [
		{ from: 'shop', to: 'queue', label: 'new order' },
		{ from: 'queue', to: 'worker', label: 'next one' },
		{ from: 'worker', to: 'queue', label: 'failed' },
		{ from: 'queue', to: 'dead', label: 'failed too often' },
	],
	steps: [
		{ text: 'The shop puts an order into the queue.', boxes: ['shop', 'queue'] },
		{ text: 'A worker takes it, and gives it back when it fails.[^retry]', boxes: ['queue', 'worker', 'queue'] },
		{ text: 'After `3` tries it moves on.', boxes: ['queue', 'dead'] },
	],
};

describe('renderIdea', () => {
	const html = renderIdea(IDEA, 'it');

	it('says that it is an idea and not the project, and that its data is made up', () => {
		assert.match(
			html,
			/<h4>A &lt;queue&gt;<span class="chip chip--made"><span class="sign" aria-hidden="true">✎<\/span>Made-up data<\/span><\/h4>/,
		);
		assert.match(html, /A drawing of the idea, not of this project\./);

		const plain = { ...IDEA, nodes: IDEA.nodes.map(({ sample: _sample, ...node }) => node) };

		assert.doesNotMatch(renderIdea(plain, 'it'), /Made-up data/);
	});

	it('calls no box added or changed', () => {
		assert.doesNotMatch(html, /by this PR|Not changed/);
	});

	it('lights the boxes of a step and the arrows between them in that order, and no arrow back', () => {
		assert.deepEqual(
			[...html.matchAll(/data-parts="([^"]*)"/g)].map(([, parts]) => parts),
			['.n0,.n1,.e0', '.n1,.n2,.n1,.e1,.e2', '.n1,.n3,.e3'],
		);
	});

	it('puts the number of a source beside the button of its step, because a button holds no link', () => {
		assert.match(html, /gives it back when it fails\.<\/span><\/button><sup data-cite="retry"><\/sup><\/li>/);
	});
});

describe('the steps of a drawing in a browser', () => {
	let browser;
	let page;
	const button = (name) => page.getByRole('button', { name, exact: true });
	const step = (name) => page.locator('.idea-steps').getByRole('button', { name });
	const status = () => page.locator('.idea-moves').getByRole('status').textContent();
	const lit = () => page.locator('.drawing .box.lit').count();
	/** Returns the colour of the name in a box. */
	const colourOf = (index) =>
		page.locator(`.drawing .box.n${index} .name`).evaluate((name) => {
			name.getAnimations().forEach((animation) => animation.finish());

			return getComputedStyle(name).fill;
		});

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage({ viewport: { width: 900, height: 700 } });
		page.setDefaultTimeout(5000);
	});

	beforeEach(() =>
		page.setContent(
			`<!doctype html><style>:root{${STANDARD_PROPERTIES}}${VIEWER_STYLE}${DIAGRAM_STYLE}${IDEA_STYLE}</style>${renderIdea(IDEA, 'it')}`,
		),
	);

	after(() => browser.close());

	it('goes forwards and back, lights each step, and says where it is', async () => {
		assert.deepEqual([await status(), await lit()], ['3 steps', 0]);
		assert.equal(await button('Back').getAttribute('aria-disabled'), 'true');
		await button('Next').click();
		assert.deepEqual([await status(), await lit()], ['1 of 3', 2]);
		assert.notEqual(await colourOf(0), await colourOf(3));
		await button('Next').click();
		await button('Next').click();
		assert.equal(await button('Next').getAttribute('aria-disabled'), 'true');
		// It can still be pressed, so that the focus of a reader with a keyboard stays there.
		await button('Next').click({ force: true });
		assert.equal(await status(), '3 of 3');
		await button('Back').click();
		assert.equal(await step('A worker takes it').getAttribute('aria-pressed'), 'true');
	});

	it('goes to a step that is pressed, and shows everything again when it is pressed twice', async () => {
		await step('After 3 tries').click();
		assert.deepEqual([await status(), await lit()], ['3 of 3', 2]);
		await step('After 3 tries').click();
		assert.deepEqual([await status(), await lit()], ['3 steps', 0]);
		assert.equal(await colourOf(0), await colourOf(3));
	});

	it('works with the keyboard alone', async () => {
		await button('Next').focus();
		await page.keyboard.press('Enter');
		await page.keyboard.press('Space');
		assert.equal(await status(), '2 of 3');
	});

	it('moves the drawing to the step that is out of sight', async () => {
		await page.setViewportSize({ width: 320, height: 500 });
		await step('After 3 tries').click();

		const isSeen = await page
			.locator('.drawing .lit')
			.first()
			.evaluate((part) => {
				const place = part.getBoundingClientRect();
				const view = part.closest('.diagram').getBoundingClientRect();

				return (
					place.right > view.left &&
					place.left < view.right &&
					place.bottom > view.top &&
					place.top < view.bottom
				);
			});

		assert.equal(isSeen, true);
		await page.setViewportSize({ width: 900, height: 700 });
	});
});
