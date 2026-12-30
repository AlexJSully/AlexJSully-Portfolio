import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stagesOf } from '../../lib/pull-request/forms/recorded.mjs';
import { followPrinted } from '../../test-support/flow.mjs';
import { ORDERS, ORDER_FLOW } from '../../test-support/orders.mjs';
import { outcomesOf, renderHere, renderStory } from './start-to-end.mjs';

const { recorded } = ORDER_FLOW;
const [GOOD, BAD] = ORDERS.map(({ text }) => JSON.parse(text));
const REFUSED = { accepted: { out: [GOOD], refused: { b2: 'this order has no <address>' } } };

/** Returns what happens to each of the orders, whose stages print what is given. */
const tellOf = (printed, { data = ORDER_FLOW, inputs = recorded.inputs } = {}) => {
	const stages = stagesOf(data);

	return followPrinted(data, printed).map((record) => {
		const input = inputs.find(({ name }) => name === record.name);

		return { record, input, outcomes: outcomesOf(record, input, { stages, key: 'id' }) };
	});
};

/** Returns the story of the orders. */
const storyOf = (printed, { reads = [], ...options } = {}) =>
	renderStory({ told: tellOf(printed, options), reads, stages: stagesOf(options.data ?? ORDER_FLOW) });

/** Returns the text of the lines in the box of the accepted orders for the second one, after the change. */
const boxOf = (printed, options) =>
	tellOf({ head: { accepted: printed } }, options)[1].outcomes.get('accepted').marks[1];

/** Returns the text that a reader sees. */
const seen = (html) =>
	html
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();

describe('renderStory', () => {
	it('shows what goes in as its file holds it, what each commit does with it, and the reason in the words of the code', () => {
		const html = storyOf({ head: REFUSED });

		assert.match(
			seen(html),
			/2\. b2 : got through before, refused after The code reads this form.* Not in this record: address Goes in as Received orders The same before and after \{ &quot;id&quot;: &quot;b2&quot;, &quot;total&quot;: 12 \} Accepted orders Before ● Gets through as it is After ✕ Refused, in the words of the code: this order has no &lt;address&gt;/,
		);
	});

	it('says in the heading of each record how far it gets, and opens those that the commits treat differently', () => {
		const html = storyOf({ head: REFUSED });
		const folds = [...html.matchAll(/<details class="fold"( open)?><summary><h3>(.*?)<\/h3>/g)];

		assert.deepEqual(
			folds.map(([, open, heading]) => [Boolean(open), seen(heading)]),
			[
				[false, '1. a1 : got through before and after'],
				[true, '2. b2 : got through before, refused after'],
			],
		);
	});

	it('says that the code gives no reason for a record that is left out', () =>
		assert.match(
			seen(storyOf({ head: { accepted: { out: [GOOD] } } })),
			/After − Left out\. The code gives no reason\./,
		));

	it('shows a record that is altered with a sign on each line that differs, in the place of that line', () => {
		const html = storyOf({ head: { accepted: { out: [GOOD, { ...BAD, total: 13 }] } } });

		assert.match(
			seen(html),
			/After ◆ Altered \{ &quot;id&quot;: &quot;b2&quot;, − &quot;total&quot;: 12 \+ &quot;total&quot;: 13 \}/,
		);
		assert.match(html, /<span class="sign added">\+<\/span>/);
	});

	it('leaves out what neither commit prints after a stage, which does not say that the stage drops it', () => {
		const printed = { accepted: { out: [{ id: 'b2', note: 'late' }] } };
		const inputs = recorded.inputs.map((input) => ({
			...input,
			text: JSON.stringify({ id: input.name, note: 'on time', total: 12 }, null, 2),
		}));
		const data = { ...ORDER_FLOW, recorded: { ...recorded, inputs } };
		const [, { outcomes }] = tellOf({ base: printed, head: printed }, { data, inputs });
		const { html, marks } = outcomes.get('accepted');

		assert.match(seen(html[1]), /^◆ Altered .*− &quot;note&quot;: &quot;on time&quot;/);
		assert.doesNotMatch(html[1], /total/);
		assert.ok(!marks[1].some(({ text }) => text.includes('total')));
	});

	it('marks no line of a record that becomes something else, where every line would carry a sign', () => {
		const html = storyOf({ head: { accepted: { out: [GOOD, { id: 'b2', text: 'Order b2\nTotal 12' }] } } });

		assert.match(seen(html), /After ◆ Altered Order b2 Total 12/);
		assert.doesNotMatch(html, /class="sign (added|removed)"/);
	});

	it('says where a record does not get, where a stage is not there, and how often one comes out', () => {
		const stages = [
			...recorded.stages,
			{ ...recorded.stages[1], box: 'sent', role: 'sink' },
			{ ...recorded.stages[1], box: 'told', role: 'sink' },
		];
		const box = (id) => ({ id, label: id, shape: 'documents', kind: 'context' });
		const data = {
			...ORDER_FLOW,
			before: { ...ORDER_FLOW.before, nodes: [...ORDER_FLOW.before.nodes, box('sent')] },
			after: { ...ORDER_FLOW.after, nodes: [...ORDER_FLOW.after.nodes, box('sent'), box('told')] },
			recorded: { ...recorded, stages },
		};
		const text = seen(
			storyOf({ head: { ...REFUSED, sent: { out: [GOOD, GOOD] }, told: { out: [GOOD] } } }, { data }),
		);

		assert.match(text, /sent Before ● Gets through as it is After It does not get here\./);
		assert.match(text, /told Before There is no such place\. After It does not get here\./);
		assert.match(text, /sent Before ● Gets through as it is After ● Gets through as it is, 2 times/);
	});

	it('shows a record that a stage makes, and says that no file holds it', () => {
		const text = seen(storyOf({ head: { accepted: { out: [GOOD, BAD, { id: 'n1', total: 24 }] } } }));

		assert.match(
			text,
			/3\. n1 : not there before, made by the code after It is in no file\. A stage made it\..*After \+ New here .*&quot;total&quot;: 24/,
		);
	});

	it('shows what is read beside the records once, before them', () => {
		const read = {
			label: 'The rules',
			path: 'demo/rules.txt',
			text: 'address 1..1\n',
			why: 'It asks for an address.',
		};
		const html = storyOf({ head: REFUSED }, { reads: [read] });

		assert.equal(seen(html).match(/address 1\.\.1/g).length, 1);
		assert.match(seen(html), /^Read beside every record: The rules It asks for an address\. address 1\.\.1 1\. a1/);
	});

	it('says on which commit something is read where the other one has no box for it', () => {
		const read = {
			label: 'The rules',
			path: 'demo/rules.txt',
			text: 'address 1..1\n',
			why: 'It asks for an address.',
		};
		const saidOf = (only) => seen(storyOf({ head: REFUSED }, { reads: [{ ...read, only }] }));

		assert.match(saidOf('head'), /^Read beside every record, only after the change: The rules /);
		assert.match(saidOf('base'), /^Read beside every record, only before the change: The rules /);
	});

	it('writes data of a text format as its text, in the colours of the ending of its file', () => {
		const inputs = [
			{ ...ORDERS[0], path: 'demo/a1.yaml', text: 'id: a1\n' },
			{ ...ORDERS[1], path: 'demo/b2.yaml', text: 'id: b2\n' },
		];
		const html = storyOf({ head: REFUSED }, { inputs });

		assert.match(html, /<hl path="demo\/b2\.yaml" side="" line="1"/);
		assert.match(seen(html), /The same before and after id: b2 Accepted/);
	});
});

describe('outcomesOf', () => {
	const texts = (lines) => lines.map(({ text }) => text);

	it('puts in the box where a record starts what its file holds', () => {
		const [, { outcomes }] = tellOf({});

		assert.deepEqual(
			outcomes.get('received').marks.map(texts),
			Array(2).fill(['{', '  "id": "b2",', '  "total": 12', '}']),
		);
	});

	it('says in a box what happens there, with no data of a record that stays as it is', () => {
		assert.deepEqual(boxOf({ out: [GOOD, BAD] }), [{ text: '● Gets through as it is', is: 'passed' }]);
		assert.deepEqual(boxOf({ out: [GOOD, BAD, BAD] }), [
			{ text: '● Gets through as it is, 2 times', is: 'passed' },
		]);
		assert.deepEqual(boxOf({ out: [GOOD] }), [{ text: '− Left out', is: 'left' }]);
	});

	it('gives the reason of the code for a record that is refused, in lines that fit', () => {
		const reason = 'this order has no address, and an order without one goes nowhere';

		assert.deepEqual(texts(boxOf({ out: [GOOD], refused: { b2: reason } })), [
			'✕ Refused',
			'this order has no address, and an',
			'order without one goes nowhere',
		]);
	});

	it('shows only what differs of a record that is altered, with a line around it and a sign for the rest', () => {
		const long = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((name) => [name, 1]));
		const [first] = recorded.inputs;
		const order = { id: 'b2', ...long };
		const inputs = [first, { ...first, name: 'b2', path: 'demo/b2.json', text: JSON.stringify(order, null, 2) }];
		const data = { ...ORDER_FLOW, recorded: { ...recorded, inputs } };
		const lines = boxOf({ out: [GOOD, { ...order, d: 2 }] }, { data, inputs });

		assert.deepEqual(lines, [
			{ text: '◆ Altered', is: 'altered' },
			{ text: '…' },
			{ text: '  "c": 1,' },
			{ text: '  "d": 1,', change: 'removed' },
			{ text: '  "d": 2,', change: 'added' },
			{ text: '  "e": 1,' },
			{ text: '…' },
		]);
	});

	it('never fills a box with more lines than fit', () => {
		const order = {
			id: 'b2',
			...Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`f${index}`, index])),
		};
		const lines = boxOf({ out: [GOOD, order] });

		assert.equal(lines.length, 8);
		assert.deepEqual(lines.at(-1), { text: '…' });
		assert.equal(lines[0].is, 'altered');
	});
});

describe('renderHere', () => {
	it('names the record and the place, and escapes them', () => {
		assert.equal(
			seen(renderHere('<b2>', 'Check', ['<p>x</p>', '<p>y</p>'])),
			'What happens to &lt;b2&gt; at Check Before x After y',
		);
	});
});
