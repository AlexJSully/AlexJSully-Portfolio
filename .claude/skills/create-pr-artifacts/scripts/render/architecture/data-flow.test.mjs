import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nameArrows, renderCarried, renderDataChanges, renderDataStep, renderLinkedStep } from './data-flow.mjs';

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

	it('says nothing when only the way that data is read changes', () => {
		const edges = [{ from: 'api', to: 'db', faces: [{}, {}] }];

		assert.equal(renderDataChanges({ ...MERGED, edges }, []), '');
	});

	it('names an arrow that carries no record in general words', () => {
		const edges = [{ from: 'api', to: 'db', faces: [null, { change: 'added' }] }];

		assert.match(renderDataChanges({ ...MERGED, edges }, []), />\+<\/strong> Data now goes from api to db</);
	});

	it('says that the examples are made up, where there are any', () => {
		assert.match(html, /such as sam[\s\S]*Made-up data<\/span> <span>The examples show the form of each field\./);
		assert.ok(
			!renderDataChanges(
				MERGED,
				[RECORDS[0], RECORDS[1]].map((record) => ({ ...record, before: null })),
			).includes('Made-up data'),
		);
	});
});

describe('the data at a step', () => {
	const sampled = (id, before, after) => ({
		id,
		faces: [
			{ label: id, sample: before },
			{ label: id, sample: after },
		],
	});
	const nodes = [sampled('file', ['a: 1'], ['a: 1']), sampled('check', ['found: 0'], ['found: <1>']), box('log')];
	const step = (from, to) => ({ title: 'Check `a`', from, to, before: 'Finds none.', after: 'Finds it.' });

	it('shows what goes in and what comes out, with the lines that only one side has', () => {
		const html = renderDataStep(step('file', 'check'), [MERGED.edges[2]], { nodes, records: RECORDS });

		assert.match(html, /In file<[\s\S]*Same before and after<[\s\S]*In check</);
		assert.match(html, /<span class="removed">− found: 0<\/span>[\s\S]*<span class="added">\+ found: &lt;1&gt;</);
		assert.match(html, /Event/);
	});

	it('is shown beside a step of the parts, with a button that goes there', () => {
		const html = renderLinkedStep(step('file', 'check'), 1, { view: 'data', nodes });

		assert.match(
			html,
			/In the data<\/span> Check <code translate="no">a<\/code>[\s\S]*found: 0[\s\S]*data-1[^>]*>See it in the data/,
		);
	});

	it('is told in words where neither box holds any', () => {
		const html = renderLinkedStep(step('log', 'log'), 0, { view: 'data', nodes });

		assert.match(html, /Finds none\.[\s\S]*Finds it\./);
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
					{ from: 'a', to: 'b' },
				],
			},
			RECORDS,
		);

		assert.deepEqual(
			edges.map(({ label }) => label),
			['Event', 'insert', undefined],
		);
	});
});
