import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainParts, renderChanges } from './explore.mjs';

const PR = { repo: 'o/r', baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40) };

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
					sample: ['failed: <1>'],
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
	const [api, send, log] = explainParts(PR, MERGED);

	it('says why a part changes, what it does before and after, and where its code is', () => {
		assert.match(api.html, /Changed by this PR[\s\S]*It was slow\.[\s\S]*Waits\.[\s\S]*Queues\./);
		assert.match(api.html, new RegExp(`blob/${PR.headSha}/a\\.py#L1-L9"><code translate="no">a\\.py:1-9`));
		assert.match(
			send.html,
			new RegExp(`blob/${PR.baseSha}/old\\.py"><code translate="no">old\\.py</code></a> \\(before\\)`),
		);
	});

	it('says what the part is, and shows the data that is there', () => {
		assert.match(api.html, /<p class="muted">Server<\/p>/);
		assert.ok(!api.html.includes('The data here'));
		assert.match(log.html, /The data here<[\s\S]*Before<\/h4><p class="muted">Nothing\.[\s\S]*failed: &lt;1&gt;/);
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

describe('renderChanges', () => {
	it('lists each part that changes with its reason, and leads to it', () => {
		const html = renderChanges('parts', MERGED, 4);

		assert.match(html, /What changes<[\s\S]*parts-4[\s\S]*>API<[\s\S]*Changed by this PR[\s\S]*It was slow\./);
		assert.match(html, /parts-6[\s\S]*>Log<[\s\S]*Keeps &lt;failures&gt;\./);
	});

	it('shows nothing where no part changes', () => {
		const face = { id: 'api', label: 'API', shape: 'server', kind: 'context' };

		assert.equal(renderChanges('parts', { nodes: [{ id: 'api', faces: [face, face] }], edges: [] }, 0), '');
	});
});
