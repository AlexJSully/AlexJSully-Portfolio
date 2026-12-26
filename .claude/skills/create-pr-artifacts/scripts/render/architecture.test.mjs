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
			{ id: 'a', label: 'Page', shape: 'screen', kind: 'context' },
			{ id: 'b', label: 'Inline search', shape: 'function', kind: 'removed' },
		],
		edges: [{ from: 'a', to: 'b' }],
		points: ['Runs on `main` thread'],
	},
	after: {
		nodes: [
			{ id: 'a', label: 'Page', shape: 'screen', kind: 'context' },
			{ id: 'b', label: 'Worker', shape: 'process', kind: 'new' },
		],
		edges: [{ from: 'a', to: 'b' }],
		points: [],
	},
	walk: [
		{ title: 'Ask', from: 'a', to: 'b', before: 'Waits.', after: 'Goes on.' },
		{ title: 'Answer', from: 'b', to: 'a', before: 'Returns.', after: 'Returns.' },
	],
	data: { skip: 'The same data goes to the same places.' },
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

	it('compares the data itself, and marks each line that only one side has', () => {
		const { data } = ARCHITECTURE;
		const [first, second] = data.after.nodes;
		const edges = [{ from: 'a', to: 'b' }];
		const changed = {
			...data,
			before: { ...data.before, edges },
			after: { edges, nodes: [first, { ...second, sample: ['saved: no'] }] },
			records: undefined,
		};
		const page = renderArchitecture(PR, { ...ARCHITECTURE, data: changed });
		const [, before, after] = page.split(/id="data-(?:before|after)-tip"/);

		assert.deepEqual(pageProblems(page), []);
		assert.match(before, /class="data data--removed"[^>]*>−\u00a0saved:\u00a0yes</);
		assert.match(after, /class="data data--added"[^>]*>\+\u00a0saved:\u00a0no</);
		assert.match(page, /The data in the boxes is made up/);
		assert.ok(!page.includes('What changes in the data'));
	});

	it('says as text what both diagrams of the data show', () => {
		const [, card] = renderArchitecture(PR, ARCHITECTURE).split('<h2>How the data flows</h2>');
		const [before, after] = card.split('</section>')[0].split('<details class="as-text">').slice(1);

		assert.match(before, /<pre class="sample">name: sam<\/pre>/);
		assert.match(after, /<pre class="sample">saved: yes<\/pre>/);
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
		// Without motion, the page is at its place as soon as it scrolls.
		page = await browser.newPage({ reducedMotion: 'reduce' });
		await page.setContent(renderArchitecture(PR, ARCHITECTURE));
	});

	after(() => browser.close());

	const shown = (view) => page.locator(`.focus:has([name=${view}]) .about h3:visible`).allTextContents();

	/** Picks a step, a part or the whole, whose radio button is behind its label. */
	const pick = (id) => page.locator(`label:has(#${id})`).click();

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

	it('moves the data along with a step that belongs to it, and lets go of it on one that does not', async () => {
		const [back, next] = await page.locator('.focus:has([name=parts]) .move:not(.linked *)').all();

		await pick('parts-none');
		await page.evaluate(() => scrollTo(0, 0));
		await next.click();
		assert.match((await shown('data')).join(), /Step 2 of 2 Save/);
		assert.equal(await page.locator('.focus:has([name=data]) .abouts').getAttribute('aria-live'), 'off');
		assert.ok(
			(await page.locator('#data-1').evaluate((radio) => radio.closest('.focus').getBoundingClientRect().top)) >
				(await page.evaluate(() => innerHeight / 2)),
			'the page went to the data by itself',
		);
		await next.click();
		assert.match((await shown('parts')).join(), /Step 2 of 2 Answer/);
		assert.deepEqual(await shown('data'), []);
		await back.click();
		assert.match((await shown('data')).join(), /Step 2 of 2 Save/);
	});

	it('lets go of the data when a part or the whole is picked', async () => {
		const next = page.locator('.focus:has([name=parts]) .move:not(.linked *)').last();

		for (const letGo of [
			() => page.locator('.focus:has([name=parts]) .shot--after .n0').click(),
			() => pick('parts-2'),
			() => pick('parts-none'),
		]) {
			await pick('parts-none');
			await next.click();
			assert.equal((await shown('data')).length, 1);
			await letGo();
			assert.deepEqual(await shown('data'), []);
		}
	});

	it('announces what a reader picks in the data, after the parts moved it in silence', async () => {
		const live = () => page.locator('.focus:has([name=data]) .abouts').getAttribute('aria-live');

		for (const choose of [
			() => page.locator('.focus:has([name=data]) .shot--after .n0').click(),
			() => pick('data-none'),
		]) {
			await pick('parts-none');
			await pick('parts-0');
			assert.equal(await live(), 'off');
			await choose();
			assert.equal(await live(), 'polite');
		}
	});

	it('goes to the data only when its button is pressed', async () => {
		await pick('parts-0');
		await page.getByRole('button', { name: 'See it in the data diagram' }).click();

		assert.equal(await page.evaluate(() => document.activeElement.id), 'data-1');
		assert.equal(await page.locator('.focus:has([name=data]) .abouts').getAttribute('aria-live'), 'polite');
		assert.ok(
			await page.locator('.focus:has([name=data]) .shot--after .link.e0').evaluate((arrow) => {
				const { top, bottom } = arrow.getBoundingClientRect();

				return top >= 0 && bottom <= innerHeight;
			}),
		);
	});

	it('puts before and after side by side wherever a diagram has the room, whatever the other one needs', async () => {
		const wide = ['c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({ id, label: id, shape: 'module', kind: 'context' }));
		const spread = (side) => ({
			...side,
			nodes: [...side.nodes, ...wide],
			edges: [...side.edges, ...wide.map(({ id }) => ({ from: id, to: 'b' })), { from: 'b', to: 'a' }],
		});
		const tops = (view) =>
			Promise.all(
				['before', 'after'].map(async (side) => {
					const shot = page.locator(`.focus:has([name=${view}]) .shot--${side}`);

					return (await shot.boundingBox()).y;
				}),
			);

		await page.setContent(
			renderArchitecture(PR, {
				...ARCHITECTURE,
				before: spread(ARCHITECTURE.before),
				after: spread(ARCHITECTURE.after),
			}),
		);

		const [parts, data] = [await tops('parts'), await tops('data')];

		assert.notEqual(parts[0], parts[1]);
		assert.equal(data[0], data[1]);
	});

	it('works from the keyboard', async () => {
		await page.locator('#parts-none').focus();
		await page.keyboard.press('ArrowRight');
		assert.equal((await shown('parts')).length, 1);
	});
});
