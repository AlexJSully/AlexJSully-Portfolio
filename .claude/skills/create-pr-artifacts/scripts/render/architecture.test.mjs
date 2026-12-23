import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageProblems } from '../lib/core/guard.mjs';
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
			{ id: 'a', label: 'Page', kind: 'context' },
			{ id: 'b', label: 'Inline search', kind: 'removed' },
		],
		edges: [{ from: 'a', to: 'b' }],
		points: ['Runs on `main` thread'],
	},
	after: {
		nodes: [
			{ id: 'a', label: 'Page', kind: 'context' },
			{ id: 'b', label: 'Worker', kind: 'new' },
		],
		edges: [{ from: 'a', to: 'b' }],
		points: [],
	},
};

describe('renderArchitecture', () => {
	const html = renderArchitecture(PR, DATA);

	it('can be published', () => assert.deepEqual(pageProblems(html), []));

	it('compares before with after, each with its own arrow heads', () => {
		assert.match(html, /shot--before">.*id="before-tip".*shot--after">.*id="after-tip"/);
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
});
