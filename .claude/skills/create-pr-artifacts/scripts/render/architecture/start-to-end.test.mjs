import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stagesOf } from '../../lib/pull-request/forms/recorded.mjs';
import { followPrinted } from '../../test-support/flow.mjs';
import { ORDERS, ORDER_FLOW } from '../../test-support/orders.mjs';
import { renderStory } from './start-to-end.mjs';

const { recorded } = ORDER_FLOW;
const [GOOD, BAD] = ORDERS.map(({ text }) => JSON.parse(text));
const REFUSED = { accepted: { out: [GOOD], refused: { b2: 'this order has no <address>' } } };

/** Returns the story of the orders, whose stages print what is given. */
const storyOf = (printed, { data = ORDER_FLOW, reads = [], inputs = recorded.inputs } = {}) =>
	renderStory({
		inputs,
		reads,
		stages: stagesOf(data),
		records: followPrinted(data, printed),
		key: 'id',
		labels: new Map([['rules', 'The rules']]),
	});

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
			/2\. b2 The code reads this form.* Not in this record: address Goes in as Received orders The same before and after \{ &quot;id&quot;: &quot;b2&quot;, &quot;total&quot;: 12 \} Accepted orders Before ● Gets through as it is After ✕ Refused, in the words of the code: this order has no &lt;address&gt;/,
		);
	});

	it('tells first of the records that the commits treat differently, and shows the others as well', () => {
		const text = seen(storyOf({ head: REFUSED }));

		assert.match(
			text,
			/2\. b2 .*1 record that both commits treat alike 1\. a1 .*Accepted orders The same before and after ●/,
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

		assert.match(text, /3\. n1 It is in no file\. A stage made it\..*After \+ New here .*&quot;total&quot;: 24/);
	});

	it('shows what is read beside the records once, before them', () => {
		const read = { box: 'rules', path: 'demo/rules.txt', text: 'address 1..1\n', why: 'It asks for an address.' };
		const html = storyOf({ head: REFUSED }, { reads: [read] });

		assert.equal(seen(html).match(/address 1\.\.1/g).length, 1);
		assert.match(seen(html), /^Read beside every record: The rules It asks for an address\. address 1\.\.1 2\. b2/);
	});

	it('says on which commit something is read where the other one has no box for it', () => {
		const read = { box: 'rules', path: 'demo/rules.txt', text: 'address 1..1\n', why: 'It asks for an address.' };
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
