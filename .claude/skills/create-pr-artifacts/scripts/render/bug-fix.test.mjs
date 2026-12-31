import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareRuns } from '../lib/runs/compare-runs.mjs';
import { readCalls } from '../lib/runs/read-calls.mjs';
import { mountAsGitHub, openTestBrowser } from '../test-support/browser.mjs';
import { madeCall } from '../test-support/calls.mjs';
import { assertClear } from '../test-support/contrast.mjs';
import { SERVICE } from '../test-support/forms.mjs';
import { PULL, mainOf } from '../test-support/pull-request.mjs';
import { renderBugFix } from './bug-fix.mjs';

const side = (text, isMet, wrong, rest = {}) => ({
	outcome: { text, ...rest },
	checks: [{ say: 'Shows `total 15`', isMet }],
	wrong,
	runs: 3,
});
const CASE = {
	title: 'An order with a gift card',
	command: 'node a.js',
	expect: { prints: 'total 15', why: 'The issue asks for it.[^why]' },
	base: side('total 10', false, 3),
	head: side('total 15', true, 0),
	compared: null,
};
const place = (file, code, commit) => ({ text: `About ${file}.`, file, lines: [1, 2], side: commit, code });
const page = (rest = {}) =>
	renderBugFix(PULL, {
		title: 'Charged twice',
		reported: 'A customer paid.',
		cause: place('a.js', 'x();\nx();', 'base'),
		fix: place('a.js', 'x();', 'head'),
		isOneStretch: true,
		guard: null,
		files: [],
		services: [],
		cases: [CASE],
		...rest,
	});

describe('renderBugFix', () => {
	it('shows what went wrong beside what happens now, in words and not only in colour', () => {
		const html = page();

		assert.match(
			html,
			/Before <strong>wrong<\/strong><small>in all 3 runs.*After <strong>right<\/strong><small>in all 3 runs/s,
		);
		assert.match(
			html,
			/<span class="sr">Wrong: <\/span>Does not show <code[^>]*>total 15.*<span class="sr">Right: <\/span>Shows <code[^>]*>total 15/s,
		);
		assert.match(html, /total <mark>10<\/mark>.*total <mark>15<\/mark>/s);
	});

	it('shows the data that goes in before what comes out, with the line that matters marked and why it does', () => {
		const files = [{ path: 'demo/order.json', text: '{\n  "id": "a1",\n  "giftCard": 5\n}' }];
		const data = { from: 'demo/order.json', look: '"giftCard": 5', text: 'The order has a gift card.[^why]' };
		const html = mainOf(page({ files, cases: [{ ...CASE, data }] }));

		assert.match(html, /What goes in.*demo\/order\.json.*The order has a gift card\./s);
		assert.match(html, /class="look"[^>]*><span class="sr">The line that matters: <\/span>.*<mark>/);
		assert.equal(html.match(/class="look"/g).length, 1);
		assert.ok(html.indexOf('What goes in') < html.indexOf('Before <strong>wrong'));
	});

	it('shows the data of what stays right too, so that a reader can compare both', () => {
		const files = [{ path: 'demo/plain.json', text: '{ "id": "a2" }' }];
		const data = { from: 'demo/plain.json', look: '"id"', text: 'It has no gift card.[^why]' };
		const kept = { ...CASE, title: 'No card', control: 'It has to stay.', data };

		assert.match(page({ files, cases: [CASE, kept] }), /Still right on both.*What goes in.*It has no gift card/s);
	});

	it('says why no data decides it, when none does', () => {
		const data = { skip: 'It fails for every order.[^why]' };

		assert.match(page({ cases: [{ ...CASE, data }] }), /No data decides it:<\/strong> It fails for every order\./);
	});

	it('says what proves that this is right, also for what stays right', () => {
		const html = page({ cases: [CASE, { ...CASE, title: 'No card', control: 'It has to stay.' }] });

		assert.match(html, /Expected:<\/strong> The issue asks for it\./);
		assert.equal(html.match(/The issue asks for it\./g).length, 2);
	});

	it('shows cause and repair as one edit in one file, with links to the lines of each commit', () => {
		const html = page();

		assert.match(html, new RegExp(`blob/${PULL.baseSha}/a\\.js#L1-L2`));
		assert.match(html, new RegExp(`blob/${PULL.headSha}/a\\.js#L1-L2`));
		assert.match(html, /class="was" data-sign="−">.*x\(\);/);
		assert.doesNotMatch(
			page({ isOneStretch: false, fix: place('b.js', 'y();', 'head') }),
			/class="now"[^>]*>[^<]*<span class="sr">After: <\/span>y/,
		);
	});

	it('marks no line as added or removed when both are apart from each other in one file', () => {
		assert.doesNotMatch(mainOf(page({ isOneStretch: false })), /class="(was|now)"[^>]*>.*[xy]\(\);/);
	});

	it('gives every block of code a name of its own', () => {
		const html = page({
			isOneStretch: false,
			fix: place('b.js', 'y();', 'head'),
			guard: place('a.test.js', 'it();', 'head'),
		});
		const names = [...html.matchAll(/<pre class="lines"[^>]*aria-label="([^"]*, lines? [^"]*)"/g)].map(
			([, name]) => name,
		);

		assert.equal(names.length, 3);
		assert.equal(new Set(names).size, 3, names.join());
	});

	it('names the test that guards it, or says that none does', () => {
		assert.match(page(), /No test in this pull request fails if the fault comes back/);
		assert.match(page({ guard: place('a.test.js', 'it();', 'head') }), /About a\.test\.js\./);
	});

	it('says that a fault which shows only at times can still be there, and lists what stays right', () => {
		const rare = { ...CASE, base: side('total 10', false, 1) };
		const html = page({ cases: [rare, { ...CASE, title: 'No card', control: 'It has to stay.' }] });

		assert.match(html, /in 1 of 3 runs/);
		assert.match(html, /do not prove that it is gone for good/);
		assert.match(html, /Still right on both commits.*No card.*It has to stay\./s);
	});

	it('names calls that differ, and nothing that depends on how long a synthetic answer takes', () => {
		const chain = (ms, count) => ({
			calls: readCalls(
				Array.from({ length: count }, (_, at) => madeCall(`/${at}`, at * ms, { end: (at + 1) * ms })),
			),
			text: 'x',
			exit: 0,
		});
		const draw = (ms, before) => {
			const compared = compareRuns({ base: [chain(ms, before)], head: [chain(90, 1)] });

			return page({ services: [SERVICE], cases: [{ ...CASE, compared }] });
		};

		assert.match(draw(10, 3), /Calls to other services: 1 call instead of 3\./);
		assert.equal(draw(10, 3), draw(90, 3));
		assert.doesNotMatch(draw(10, 1), /Calls to other services/);
	});

	it('says who answered before it shows what came out, and marks that as synthetic', () => {
		const html = page({ services: [SERVICE] });

		assert.ok(html.indexOf('Who answered the calls') < html.indexOf('An order with a gift card'));
		assert.match(html, /Synthetic data<\/span> <span>What comes out depends on synthetic answers of Rates\./);
		assert.doesNotMatch(mainOf(page()), /Synthetic data/);
	});

	it('shows pictures of a page, with words for whoever cannot see them, and where it stopped', () => {
		const pictures = { base: 'data:a', head: 'data:b', width: 1280 };
		const base = side('', false, 3, { failed: { title: 'Click Menu' } });
		const html = page({ cases: [{ ...CASE, command: undefined, page: { path: '/' }, pictures, base }] });

		assert.match(html, /alt="An order with a gift card, before the change: wrong"/);
		assert.match(html, /It stops at <code translate="no">Click Menu<\/code>/);
	});
});

describe('what stands on the page', () => {
	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(
			page({
				files: [{ path: 'demo/order.json', text: '{\n  "id": "a1",\n  "giftCard": 5\n}' }],
				cases: [
					{
						...CASE,
						data: { from: 'demo/order.json', look: '"giftCard"', text: 'It has a gift card.[^why]' },
					},
				],
			}),
		));

	it('shows the words that differ on a phone without a sideways scroll', async (test) => {
		const browser = await openTestBrowser();

		test.after(() => browser.close());

		const tab = await browser.newPage({ viewport: { width: 390, height: 800 } });
		const long = 'input still held after the call of the validator: ';

		await mountAsGitHub(
			tab,
			page({ cases: [{ ...CASE, base: side(`${long}true`, false, 3), head: side(`${long}false`, true, 0) }] }),
		);

		const hidden = await tab
			.locator('.side .lines')
			.evaluateAll((blocks) => blocks.map((block) => block.scrollWidth - block.clientWidth));

		assert.deepEqual(hidden, [0, 0]);
	});

	it('makes a link that stands alone tall enough to select', async (test) => {
		const browser = await openTestBrowser();

		test.after(() => browser.close());

		const tab = await browser.newPage();

		await mountAsGitHub(tab, page());

		const heights = await tab
			.locator('.because .where')
			.evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));

		assert.equal(heights.length, 2);
		assert.ok(Math.min(...heights) >= 24, `${heights}`);
	});
});
