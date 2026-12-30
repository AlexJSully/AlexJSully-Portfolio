import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { compareCalls, readCalls } from '../../lib/runs/read-calls.mjs';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { madeCall } from '../../test-support/calls.mjs';
import { PULL } from '../../test-support/pull-request.mjs';
import { renderPage } from '../page/page.mjs';
import { compareStyle } from '../parts/compare.mjs';
import { WATERFALL_STYLE, listRows, renderWaterfalls } from './waterfall.mjs';

const nameOf = ({ path }) => path;

/** Reads the calls of both commits and compares them. */
function compared(base, head) {
	const [older, newer] = [base, head].map(readCalls);
	const marks = compareCalls(older, newer);

	return { base: { calls: older, marks: marks.base }, head: { calls: newer, marks: marks.head } };
}

/** Returns the rows of calls that only the head commit makes. */
const rowsOf = (calls) => listRows(...Object.values(compared([], calls)), nameOf);

/** Returns how many calls each row holds. */
const sizesOf = (calls) => rowsOf(calls).map(({ head }) => head.length);

/** Calls one after another, one for each path. */
const chain = (...paths) => paths.map((path, at) => madeCall(path, at * 20));

/** Draws the calls of both commits. */
const draw = (base, head) =>
	renderWaterfalls('calls-0', { title: 'It fails', ...compared(base, head) }, { hasNames: true, nameOf });

describe('listRows', () => {
	it('joins four or more calls in a row that ask for the like, and no fewer', () => {
		const calls = (count) => chain(...Array.from({ length: count }, (_, id) => `/users/${id}`));

		assert.deepEqual(sizesOf(calls(4)), [4]);
		assert.deepEqual(sizesOf(calls(3)), [1, 1, 1]);
	});

	it('keeps a call that fails, or fails in another way, apart, because one row says how all of its calls ended', () => {
		const sizes = (statuses) =>
			sizesOf(statuses.map((status, id) => madeCall(`/users/${id}`, id * 20, { status })));

		assert.deepEqual(sizes([200, 200, 200, 200, 500]), [4, 1]);
		assert.deepEqual(sizes([404, 404, 404, 404, 403]), [4, 1]);
	});

	it('keeps a repeat apart from the calls beside it, so that its chip is never lost', () =>
		assert.deepEqual(sizesOf(chain(...[0, 1, 2, 3, 3, 4].map((id) => `/users/${id}`))), [4, 1, 1]));

	it('gives a call that both commits make one row, and any other a row in which the other commit has nothing', () => {
		const { base, head } = compared(chain('/a', '/old', '/z'), chain('/a', '/new', '/newer', '/z'));

		assert.deepEqual(
			listRows(base, head, nameOf).map((row) => [row.path, row.change, row.base.length, row.head.length]),
			[
				['/a', 'same', 1, 1],
				['/old', 'only', 1, 0],
				['/new', 'only', 0, 1],
				['/newer', 'only', 0, 1],
				['/z', 'same', 1, 1],
			],
		);
	});

	it('joins the calls of both commits in the same rows, also where one of them has a call in between', () => {
		const users = [0, 1, 2, 3, 4, 5].map((id) => `/users/${id}`);
		const { base, head } = compared(chain(...users), chain(...users.slice(0, 4), '/new', ...users.slice(4)));

		assert.deepEqual(
			listRows(base, head, nameOf).map((row) => [row.base.length, row.head.length]),
			[
				[4, 4],
				[0, 1],
				[1, 1],
				[1, 1],
			],
		);
	});
});

describe('renderWaterfalls', () => {
	it('draws a bar for each call and a line for a pause, with words for whoever sees neither', () => {
		const failed = madeCall('/a', 0, { status: 503 });
		const html = draw([failed], [failed, madeCall('/a', 110)]);

		assert.match(html, /<i class="bad" style="--x:0\.00%;--w:33\.33%" data-tip="step 1: status 503/);
		assert.match(html, /<u style="--x:33\.33%;--w:33\.33%"><\/u><i class="good" style="--x:66\.67%/);
		assert.match(
			html,
			/<small>Rates<\/small><span class="did"><span class="chip chip--behaviour"><span class="sign" aria-hidden="true">↻<\/span>Retry 1<\/span> after a pause of 100 ms/,
		);
		assert.match(html, /<span class="sr"> on step 3, <\/span>/);
		assert.match(html, /Only after the change: /);
		assert.match(html, /503 failed/);
	});

	it('lets a long address break before a part of it, and not inside a word', () =>
		assert.match(
			draw([], [madeCall('/v1/apps/<id>/webConfig', 0)]),
			/<code translate="no">GET \/v1<wbr>\/apps<wbr>\/&lt;id&gt;<wbr>\/webConfig<\/code>/,
		));

	it('draws the same for answers that take longer, and numbers steps in place of a clock', () => {
		const slowed = (ms) =>
			draw(
				[0, 1, 2, 3].map((at) => madeCall(`/${'x'.repeat(at + 1)}`, at * ms, { end: (at + 1) * ms })),
				[],
			);

		assert.equal(slowed(10), slowed(900));
		assert.doesNotMatch(slowed(10), /\d m?s\b/);
		assert.match(slowed(10), /<span class="unit">Step<\/span><div><span style="--x:12\.50%">1<\/span>/);
	});

	it('numbers at most eight of many steps', () => {
		const html = draw([], chain(...Array.from({ length: 30 }, (_, at) => `/${'x'.repeat(at + 1)}`)));
		const [axis] = html.match(/<div class="scale".*?<\/div><\/div>/);

		assert.deepEqual(
			[...axis.matchAll(/%">(\d+)<\/span>/g)].map(([, number]) => Number(number)),
			[1, 5, 9, 13, 17, 21, 25, 29],
		);
	});

	it('names both sides with how many calls they make, and says when there is none', () => {
		const html = draw([], chain('/a', '/b'));

		assert.match(html, /<span>Before: no call<\/span>.*<span>After: 2 calls<\/span>/);
		assert.match(html, /<p class="none">No call at all\.<\/p>/);
	});
});

describe('the calls in use', () => {
	const SHARED = '/shared/with/a/long/address/that/takes/more/than/one/line/in/its/column/of/the/list';
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1000, height: 900 } });
		await mountAsGitHub(
			page,
			renderPage(PULL, {
				kind: 'Network calls',
				heading: 'x',
				summary: 'x',
				style: compareStyle() + WATERFALL_STYLE,
				body: draw(
					chain('/first', '/old', SHARED, '/last'),
					chain(
						'/first',
						SHARED,
						'/new',
						'/newer',
						'/last',
						...Array.from({ length: 9 }, (_, at) => `/${'x'.repeat(at + 1)}`),
					),
				),
				making: { ran: [], commands: [] },
			}),
		);
	});

	after(() => browser.close());

	/** Returns where the row of an address is on one side. */
	const topOf = (side, path) =>
		page
			.locator(`.shot--${side} .call`, { has: page.getByText(`GET ${path}`, { exact: true }) })
			.evaluate((row) => row.getBoundingClientRect().top);
	const choose = (name) => page.locator('.tools label', { hasText: name }).click();
	const countGaps = () => page.locator('.gap:visible').count();

	it('stands before above after at first, with no empty row', async () => {
		const [older, newer] = await Promise.all(
			['before', 'after'].map((side) => page.locator(`.shot--${side}`).boundingBox()),
		);

		assert.ok(older.y + older.height <= newer.y);
		assert.equal(older.x, newer.x);
		assert.equal(await countGaps(), 0);
	});

	for (const name of ['Curtain', 'Onion']) {
		it(`puts a call that both commits make in one place, and leaves the place of any other empty: ${name}`, async () => {
			await choose(name);

			for (const path of ['/first', SHARED, '/last']) {
				assert.equal(await topOf('before', path), await topOf('after', path), path);
			}

			assert.ok((await topOf('before', '/old')) > (await topOf('after', '/first')));
			assert.ok((await topOf('before', '/old')) < (await topOf('after', SHARED)));
			assert.ok((await countGaps()) > 0);
		});
	}

	it('shows twelve rows until a reader asks for every call, in every view', async () => {
		const every = page.getByLabel('Show every call');
		const count = () => page.locator('.shot--after .call:visible').count();

		for (const name of ['Top and bottom', 'Curtain']) {
			await choose(name);
			assert.equal(await count(), 11, name);
			await every.check();
			assert.equal(await count(), 14, name);
			await every.uncheck();
		}
	});
});
