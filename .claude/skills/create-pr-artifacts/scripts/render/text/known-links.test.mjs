import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL } from '../../test-support/pull-request.mjs';
import { linkKnown } from './known-links.mjs';

const PR = {
	...PULL,
	files: [
		{ path: 'src/a.ts', status: 'modified' },
		{ path: 'src/old.ts', status: 'removed' },
	],
	sources: { 'gh-12': {} },
};

/** Returns where the links lead that a page gets. */
const linksOf = (html) => [...linkKnown(PR, html).matchAll(/href="([^"]+)"/g)].map(([, url]) => url);

describe('linkKnown', () => {
	const base = `https://github.com/${PULL.repo}`;

	it('links both commits wherever a sentence names them, long or short, in code or not', () => {
		const url = `${base}/commit/${PULL.headSha}`;

		assert.deepEqual(linksOf(`<p>It is for commit ${PULL.headSha}, and a later push needs a new page.</p>`), [url]);
		assert.deepEqual(linksOf(`<figcaption>After · ${PULL.headSha.slice(0, 7)}</figcaption>`), [url]);
		assert.deepEqual(linksOf(`<p><code>${PULL.baseSha}</code></p>`), [`${base}/commit/${PULL.baseSha}`]);
	});

	it('links the files that change, and the issues that were found', () => {
		assert.deepEqual(linksOf('<p><code>src/a.ts</code> and <code>src/old.ts</code> close #12, not #99.</p>'), [
			`${base}/blob/${PULL.headSha}/src/a.ts`,
			`${base}/blob/${PULL.baseSha}/src/old.ts`,
			`${base}/issues/12`,
		]);
	});

	it('leaves alone what it does not know, what is a link or a control, and commands to copy', () => {
		const sha = PULL.headSha;

		for (const html of [
			'<p>deadbee and <code>src/b.ts</code></p>',
			`<a href="#x">${sha}</a>`,
			`<button>${sha}</button>`,
			`<pre><b>git diff</b> ${sha}</pre>`,
			`<!--${sha}-->`,
			`<p title="${sha}">x</p>`,
		]) {
			assert.equal(linkKnown(PR, html), html);
		}
	});
});
