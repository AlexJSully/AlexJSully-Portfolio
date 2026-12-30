import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { followPrinted, recordedOf } from '../../test-support/flow.mjs';
import { ORDERS, ORDER_FLOW } from '../../test-support/orders.mjs';
import { describeFlow } from './pipeline.mjs';

const [GOOD] = ORDERS.map(({ text }) => JSON.parse(text));
const PRINTED = { head: { accepted: { out: [GOOD], refused: { b2: 'no <address>' } } } };

/** The flow with one more box, which only one commit has. */
function withStage(side, box) {
	const node = { id: box, label: box, shape: 'documents', kind: 'context' };
	const [source, check] = ORDER_FLOW.recorded.stages;

	return {
		...ORDER_FLOW,
		[side]: { ...ORDER_FLOW[side], nodes: [...ORDER_FLOW[side].nodes, node] },
		recorded: {
			...ORDER_FLOW.recorded,
			stages: [source, { ...source, box, role: 'transform', file: 'other.cjs', lines: [1, 2] }, check],
		},
	};
}

describe('renderPipeline', () => {
	it('says what it comes to, and what the records are', () => {
		const { comes, notes } = recordedOf(ORDER_FLOW, PRINTED);

		assert.equal(comes, '1 of 2 records is treated differently; 1 reaches the end, and 2 did before.');
		assert.match(notes[0], /The records are synthetic\. Other records can go another way\./);
	});

	it('has a way for each record, those that the commits treat differently first, and says how each ends', () => {
		const { scenes, story } = recordedOf(ORDER_FLOW, PRINTED);

		assert.match(scenes[0].label, /<b>1<\/b> <code translate="no">b2<\/code>.*got through before, refused after\./);
		assert.match(scenes[0].label, /Treated differently/);
		assert.match(
			scenes[1].label,
			/<b>2<\/b> <code translate="no">a1<\/code>.*got through before and after\..*The same/,
		);
		assert.match(scenes[0].start, /Not in this record:[\s\S]*All of it[\s\S]*&quot;b2&quot;/);
		assert.ok(story.indexOf('b2') < story.indexOf('a1'));
	});

	it('fills the boxes with what happens to a record, and puts it on the arrows that it takes', () => {
		const { before, after } = recordedOf(ORDER_FLOW, PRINTED).scenes[0].fill(ORDER_FLOW);
		const textsOf = ({ nodes }) => nodes.map(({ marks }) => marks.map(({ text }) => text));
		const data = ['{', '  "id": "b2",', '  "total": 12', '}'];

		assert.deepEqual(textsOf(before), [data, ['● Gets through as it is']]);
		assert.deepEqual(textsOf(after), [data, ['✕ Refused', 'no <address>']]);
		assert.deepEqual(before.edges[0].token, { number: 1, is: 'passed', sign: '●' });
		assert.deepEqual(after.edges[0].token, { number: 1, is: 'refused', sign: '✕' });
	});

	it('fills the box of what is read beside the records with its file, and shows it at each step from there', () => {
		const data = {
			...ORDER_FLOW,
			after: {
				...ORDER_FLOW.after,
				nodes: [...ORDER_FLOW.after.nodes, { id: 'rules', label: 'Rules', shape: 'document', kind: 'new' }],
				edges: [...ORDER_FLOW.after.edges, { from: 'rules', to: 'accepted' }],
			},
			recorded: {
				...ORDER_FLOW.recorded,
				reads: [{ box: 'rules', path: 'demo/rules.txt', text: 'address 1..1\n', why: 'x' }],
			},
		};
		const [scene] = recordedOf(data, PRINTED).scenes;
		const { after } = scene.fill(data);

		assert.deepEqual(after.nodes[2].marks, [{ text: 'address 1..1' }]);
		assert.equal(after.edges[1].token, undefined);
		assert.match(
			scene.tell({ from: 'rules', to: 'accepted' }),
			/only after the change.*address 1\.\.1.*no &lt;address&gt;/,
		);
		assert.match(scene.holds('rules'), /address 1\.\.1/);
	});

	it('takes no step to where its record never gets', () => {
		const made = { out: [GOOD, JSON.parse(ORDERS[1].text), { id: 'n1' }] };
		const [scene] = recordedOf(withStage('after', 'sorted'), {
			head: { accepted: { out: [GOOD] }, sorted: made },
			base: {},
		}).scenes.filter(({ label }) => label.includes('n1'));

		assert.equal(scene.takes({ from: 'received', to: 'sorted' }), true);
		assert.equal(scene.takes({ from: 'sorted', to: 'received' }), false);
	});

	it('names the code of a stage on the commit that has it', () => {
		for (const side of ['before', 'after']) {
			const data = withStage(side, 'sorted');
			const filled = recordedOf(data, PRINTED).scenes[0].fill(data);
			const node = filled[side].nodes.find(({ id }) => id === 'sorted');

			assert.deepEqual(node.files, [{ path: 'other.cjs', lines: [1, 2] }], side);
		}
	});

	it('names the command that ran, or the one of each commit, and says so', () => {
		const one = recordedOf(ORDER_FLOW, PRINTED);
		const command = { before: 'node demo/run.cjs', after: 'node demo/run.cjs --strict' };
		const two = recordedOf({ ...ORDER_FLOW, recorded: { ...ORDER_FLOW.recorded, command } }, PRINTED);

		assert.match(
			one.making.ran.join(),
			/Scripts ran `node demo\/run\.cjs` on both commits in turns, 3 times on each/,
		);
		assert.match(
			two.making.ran.join(),
			/ran `node demo\/run\.cjs` on the commit before and `node demo\/run\.cjs --strict` on the one after/,
		);
		assert.ok(!one.notes.join().includes('command of its own') && two.notes.join().includes('command of its own'));
	});
});

describe('describeFlow', () => {
	it('counts the records that differ, and those that reach the end', () => {
		const records = followPrinted(ORDER_FLOW, PRINTED);

		assert.equal(
			describeFlow(records),
			'1 of 2 records is treated differently; 1 reaches the end, and 2 did before',
		);
		assert.match(describeFlow(records.slice(0, 1)), /^0 of 1 record are .*1 reaches the end, as many as before$/);
	});
});
