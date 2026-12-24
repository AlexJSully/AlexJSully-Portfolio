import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nameArrows, renderCarried, renderDataChanges } from './data-flow.mjs';

const RECORDS = [
	{
		id: 'user',
		name: 'User <b>',
		before: {
			fields: [
				{ name: 'id', type: 'int' },
				{ name: 'mail', type: 'string', example: 'sam' },
				{ name: 'age', type: 'int' },
				{ name: 'phone', type: 'string' },
			],
		},
		after: {
			fields: [
				{ name: 'id', type: 'int' },
				{ name: 'email', type: 'address', was: 'mail' },
				{ name: 'age', type: 'string' },
				{ name: 'born', type: 'date' },
			],
		},
	},
	{ id: 'event', name: 'Event', before: null, after: { fields: [{ name: 'id', type: 'int' }] } },
];

const box = (id) => ({ id, faces: [{ label: id }, { label: id }] });

const MERGED = {
	nodes: ['api', 'db', 'log'].map(box),
	edges: [
		{ from: 'api', to: 'db', faces: [{ record: 'user' }, { record: 'user' }] },
		{ from: 'api', to: 'log', faces: [{ record: 'user', change: 'removed' }, null] },
		{ from: 'db', to: 'log', faces: [null, { record: 'event', change: 'added' }] },
	],
};

describe('renderDataChanges', () => {
	const html = renderDataChanges(MERGED, RECORDS);

	it('says what happens to each field with a sign and a word', () => {
		const said = [...html.matchAll(/<tr class="is-\w+"><th[^>]*>([^<]*)/g)].map(([, text]) => text);

		assert.deepEqual(said, ['Same', '~ Renamed, new type', '~ New type', '+ Added', '− Removed', '+ Added']);
		assert.match(html, /Event, a new record/);
		assert.match(html, /User &lt;b&gt;/);
	});

	it('lists each destination that is new or dropped, and no other', () => {
		assert.match(html, />−<\/strong> User &lt;b&gt; no longer goes from api to log</);
		assert.match(html, />\+<\/strong> Event now goes from db to log</);
		assert.ok(!html.includes('from api to db'));
	});

	it('calls no destination new or dropped when only the number of arrows to it changes', () => {
		const sent = { record: 'user' };
		const listed = (...faces) => {
			const edges = [[sent, sent], faces].map((pair) => ({ from: 'api', to: 'log', faces: pair }));

			return renderDataChanges({ ...MERGED, edges }, RECORDS);
		};

		assert.match(
			listed(null, { ...sent, change: 'added' }),
			/>\+<\/strong> User &lt;b&gt; goes from api to log by one more arrow</,
		);
		assert.match(
			listed({ ...sent, change: 'removed' }, null),
			/>−<\/strong> User &lt;b&gt; goes from api to log by one arrow fewer</,
		);
	});

	it('says that the examples are made up, where there are any', () => {
		assert.match(html, /such as sam[\s\S]*The examples are made up\./);
		assert.ok(
			!renderDataChanges(
				MERGED,
				[RECORDS[0], RECORDS[1]].map((record) => ({ ...record, before: null })),
			).includes('made up'),
		);
	});
});

describe('renderCarried', () => {
	it('shows only the records of the arrows it is given', () => {
		const html = renderCarried([MERGED.edges[2]], RECORDS);

		assert.match(html, /Event/);
		assert.ok(!html.includes('User'));
	});
});

describe('nameArrows', () => {
	it('puts the name of the record on an arrow without words', () => {
		const { edges } = nameArrows(
			{
				nodes: [],
				edges: [
					{ from: 'a', to: 'b', record: 'event' },
					{ from: 'a', to: 'b', record: 'user', label: 'insert' },
				],
			},
			RECORDS,
		);

		assert.deepEqual(
			edges.map(({ label }) => label),
			['Event', 'insert'],
		);
	});
});
