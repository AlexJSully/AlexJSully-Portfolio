import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL } from '../../test-support/pull-request.mjs';
import { renderPage } from './page.mjs';
import { THIRD_PARTY, nameThirdParty, renderThirdParty, splitThirdParty } from './third-party.mjs';

/** Returns the names of what had a part in a page. */
const usedIn = (pr, text = '', kind = 'Code tour') =>
	splitThirdParty({ ...PULL, versions: 'Node.js 26.0.0', ...pr }, text, kind).used.map(({ name }) => name);

describe('what others made', () => {
	it('counts as used only where it had a part in the page', () => {
		assert.deepEqual(usedIn({}), []);
		assert.deepEqual(usedIn({ syntax: { a: '0+1keyword' } }), ['highlight.js']);
		assert.deepEqual(usedIn({ versions: 'headless Chromium 160, Node.js 26' }), [
			'playwright-core',
			'Chromium headless shell',
		]);
		assert.deepEqual(usedIn({ look: { source: 'its running page' } }), [
			'playwright-core',
			'Chromium headless shell',
		]);
		assert.deepEqual(usedIn({}, '<a class="link link--github"><div class="compare">'), [
			'Octicons',
			'Visual diff report',
		]);
		assert.deepEqual(usedIn({}, '', 'Demo'), ['FFmpeg']);
	});

	it('is on every page, used or not, with its version, its licence, its address and its scan', () => {
		const html = renderPage(PULL, {
			kind: 'Code tour',
			heading: 'x',
			summary: 'x',
			style: '',
			body: '',
			making: { ran: ['x'] },
		});

		for (const each of THIRD_PARTY) {
			const row = html.split('<li id=').find((item) => item.includes(`href="${each.url}"`)) ?? '';

			const [, id] = /^"([^"]+)"/.exec(row);

			assert.ok(html.includes(`<a href="#${id}">${nameThirdParty(each)}</a>`), each.name);
			assert.ok(row.includes(`${each.licence}. `) && row.includes(`Scanned on ${each.scan.date}: `), each.name);
		}
	});

	it('names what had no part in the page only in the folded list', () => {
		const html = renderThirdParty({ ...PULL, versions: undefined }, '', 'Demo');
		const [open, folded] = html.split('<details');

		assert.match(open, /Used for this page: <a href="#made-by-others-ffmpeg">/);
		assert.doesNotMatch(open, /Octicons/);
		assert.match(folded, /not used for this page: .*Octicons/);
	});

	it('leaves out the sentence about a part that is empty', () => {
		assert.doesNotMatch(renderThirdParty({ ...PULL, versions: undefined }, '', 'Code tour'), /Used for this page/);
	});
});
