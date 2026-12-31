import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL } from '../../test-support/pull-request.mjs';
import { explainParts, renderDifferences } from './explore.mjs';

const MERGED = {
	nodes: [
		{
			id: 'api',
			faces: [
				{ id: 'api', label: 'API', shape: 'server', kind: 'changed', detail: 'Waits.' },
				{
					id: 'api',
					label: 'API',
					shape: 'server',
					kind: 'changed',
					detail: 'Queues.',
					why: 'It was slow.',
					files: [{ path: 'a.py', lines: [1, 9] }],
				},
			],
		},
		{
			id: 'send',
			faces: [
				{
					id: 'send',
					label: 'Mailer',
					shape: 'function',
					kind: 'removed',
					mark: 'Replaced by Queue',
					files: [{ path: 'old.py' }],
				},
				{ id: 'send', label: 'Queue', shape: 'queue', kind: 'new', mark: 'Replaces Mailer' },
			],
		},
		{
			id: 'log',
			faces: [
				null,
				{
					id: 'log',
					label: 'Log',
					shape: 'disk',
					kind: 'new',
					why: 'Keeps <failures>.',
				},
			],
		},
	],
	edges: [
		{ from: 'api', to: 'send', faces: [{ label: 'send' }, { label: 'enqueue' }] },
		{ from: 'send', to: 'log', faces: [null, { change: 'added' }] },
	],
};

describe('explainParts', () => {
	const [api, send, log] = explainParts(PULL, MERGED, (id) => (id === 'log' ? '<pre>failed: &lt;1&gt;</pre>' : ''));

	it('says why a part changes, what it does before and after, and where its code is', () => {
		assert.match(api.html, /Changed by this PR[\s\S]*It was slow\.[\s\S]*Waits\.[\s\S]*Queues\./);
		assert.match(api.html, new RegExp(`blob/${PULL.headSha}/a\\.py#L1-L9"[^>]*><code translate="no">a\\.py:1-9`));
		assert.match(
			send.html,
			new RegExp(`blob/${PULL.baseSha}/old\\.py"[^>]*><code translate="no">old\\.py</code></a> \\(before\\)`),
		);
	});

	it('says what the part is, and shows the data that is there', () => {
		assert.match(api.html, /<p class="muted">Server<\/p>/);
		assert.ok(!api.html.includes('failed'));
		assert.match(log.html, /Keeps[\s\S]*<pre>failed: &lt;1&gt;<\/pre>/);
	});

	it('names both parts of a replacement', () => {
		assert.equal(send.name, 'Mailer → Queue');
		assert.match(send.html, /Replaces Mailer/);
	});

	it('says where a part is missing, and escapes what it is told', () => {
		assert.match(log.html, /Before<\/h4><p>Not there\.[\s\S]*After<\/h4><p>Log/);
		assert.match(log.html, /Keeps &lt;failures&gt;\./);
	});

	it('lights the part with what it connects to, and says what happens to each arrow', () => {
		assert.deepEqual(send.nodes, [1, 0, 2]);
		assert.deepEqual(send.picked, [1]);
		assert.deepEqual(send.edges.after, [{ index: 0 }, { index: 1 }]);
		assert.match(send.html, /<li>from API: enqueue<\/li><li><span class="added">\+ added<\/span> to Log<\/li>/);
	});
});

describe('renderDifferences', () => {
	const face = { id: 'api', label: 'API', shape: 'server', kind: 'context' };
	const listOf = (before, after, edges = []) =>
		renderDifferences('parts', { nodes: [{ id: 'api', faces: [before, after] }], edges }, { offset: 0 });

	it('lists each part that differs with what it is before and after and why, and leads to it', () => {
		const html = renderDifferences('parts', MERGED, { offset: 4 });

		assert.match(
			html,
			/parts-4[\s\S]*>API<[\s\S]*Changed by this PR[\s\S]*Before<\/h4><p>Waits\.[\s\S]*After<\/h4><p>Queues\.[\s\S]*Why:<\/strong> It was slow\./,
		);
		assert.match(html, /parts-6[\s\S]*>Log<[\s\S]*Not there\.[\s\S]*Keeps &lt;failures&gt;\./);
	});

	it('ends with what comes out on each side', () => {
		const html = renderDifferences('parts', MERGED, {
			offset: 0,
			result: { before: 'An error.', after: 'A warning.' },
		});

		assert.match(html, /What comes out in the end[\s\S]*An error\.[\s\S]*A warning\.[^<]*(?:<\/[a-z0-9]+>)*$/);
	});

	it('never says that a part which differs is the same, whatever it is that differs', () => {
		const changed = { ...face, kind: 'changed', detail: 'Reads.' };

		for (const [after, edges, expected] of [
			[{ ...changed, label: 'Reader' }, [], /Before<\/h4><p>API[\s\S]*After<\/h4><p>Reader/],
			[{ ...changed, shape: 'queue' }, [], /Before<\/h4><p>Server[\s\S]*After<\/h4><p>Queue/],
			[
				changed,
				[{ from: 'api', to: 'api', faces: [null, { label: 'asks' }] }],
				/Before<\/h4><p>No arrow to API[\s\S]*After<\/h4><p>Arrow to API: asks/,
			],
		]) {
			const html = listOf(changed, after, edges);

			assert.match(html, expected);
			assert.ok(!html.includes('Same before and after'));
		}
	});

	it('says that the code of an affected part stays', () => {
		const affected = { ...face, kind: 'affected' };

		assert.match(
			listOf({ ...affected, detail: 'Reports an error.' }, { ...affected, detail: 'Warns.' }),
			/chip--changed"><span class="sign" aria-hidden="true">≈<\/span>Same code, other result/,
		);
	});

	it('shows nothing where nothing differs', () => assert.equal(listOf(face, face), ''));
});
