import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nameArrows, renderCarried, renderDataChanges, renderDestinations, renderLinkedStep } from './data-flow.mjs';

const RECORDS = [
	{
		id: 'user',
		name: 'User <b>',
		before: {
			fields: [
				{ name: 'id', type: 'int' },
				{ name: 'mail', type: 'string' },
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
	const html = renderDataChanges(RECORDS);

	it('says what happens to each field with a sign and a word', () => {
		const said = [...html.matchAll(/<tr class="is-\w+"><th[^>]*>([^<]*)/g)].map(([, text]) => text);

		assert.deepEqual(said, ['Same', '~ Renamed, new type', '~ New type', '+ Added', '− Removed', '+ Added']);
		assert.match(html, /Event, a new record/);
		assert.match(html, /User &lt;b&gt;/);
	});

	it('is not there without a record', () => assert.equal(renderDataChanges([]), ''));
});

describe('renderDestinations', () => {
	const html = renderDestinations(MERGED, RECORDS);

	it('lists each destination that is new or dropped, and no other', () => {
		assert.match(html, />−<\/strong> User &lt;b&gt; no longer goes from api to log</);
		assert.match(html, />\+<\/strong> Event now goes from db to log</);
		assert.ok(!html.includes('from api to db'));
	});

	it('calls no destination new or dropped when only the number of arrows to it changes', () => {
		const sent = { record: 'user' };
		const listed = (...faces) => {
			const edges = [[sent, sent], faces].map((pair) => ({ from: 'api', to: 'log', faces: pair }));

			return renderDestinations({ ...MERGED, edges }, RECORDS);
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

		assert.equal(renderDestinations({ ...MERGED, edges }, []), '');
	});

	it('names an arrow that carries no record in general words', () => {
		const edges = [{ from: 'api', to: 'db', faces: [null, { change: 'added' }] }];

		assert.match(renderDestinations({ ...MERGED, edges }, []), />\+<\/strong> Data now goes from api to db</);
	});
});

describe('renderLinkedStep', () => {
	const step = { title: 'Check `a`', from: 'api', to: 'db', before: 'Finds none.', after: 'Finds it.' };

	it('shows what happens to the record there, with a button that goes to that step', () => {
		const html = renderLinkedStep(step, { view: 'data', index: 4, told: '<p>Refused</p>' });

		assert.match(
			html,
			/In the data<\/span> Check <code translate="no">a<\/code><\/h3><p>Refused<\/p>[\s\S]*data-4[^>]*>See it in the data/,
		);
		assert.ok(!html.includes('Finds'));
	});

	it('is told in words where no run says it', () => {
		assert.match(renderLinkedStep(step, { view: 'data', index: 0, told: '' }), /Finds none\.[\s\S]*Finds it\./);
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
