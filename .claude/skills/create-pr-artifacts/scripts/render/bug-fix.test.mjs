import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL } from '../test-support/calls.mjs';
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
		assert.match(html, /<span class="sr">No: <\/span>Shows <code/);
		assert.match(html, /total <mark>10<\/mark>.*total <mark>15<\/mark>/s);
	});

	it('shows cause and repair as one edit in one file, with links to the lines of each commit', () => {
		const html = page();

		assert.match(html, new RegExp(`blob/${PULL.baseSha}/a\\.js#L1-L2`));
		assert.match(html, new RegExp(`blob/${PULL.headSha}/a\\.js#L1-L2`));
		assert.match(html, /class="was" data-sign="−">.*x\(\);/);
		assert.doesNotMatch(
			page({ fix: place('b.js', 'y();', 'head') }),
			/class="now"[^>]*>[^<]*<span class="sr">After: <\/span>y/,
		);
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

	it('shows pictures of a page, with words for whoever cannot see them, and where it stopped', () => {
		const pictures = { base: 'data:a', head: 'data:b', width: 1280 };
		const base = side('', false, 3, { failed: { title: 'Click Menu' } });
		const html = page({ cases: [{ ...CASE, command: undefined, page: { path: '/' }, pictures, base }] });

		assert.match(html, /alt="An order with a gift card, before the change: wrong"/);
		assert.match(html, /It stops at <code translate="no">Click Menu<\/code>/);
	});
});
