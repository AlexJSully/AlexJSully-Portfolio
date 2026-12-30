import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { followPrinted, recordedOf } from '../../test-support/flow.mjs';
import { ORDERS, ORDER_FLOW } from '../../test-support/orders.mjs';
import { PULL } from '../../test-support/pull-request.mjs';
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
	it('says what it comes to, which record the boxes follow, and what the records are', () => {
		const { comes, follows, notes } = recordedOf(ORDER_FLOW, PRINTED);

		assert.equal(comes, '1 of 2 records is treated differently; 1 reaches the end, and 2 did before.');
		assert.match(follows, /^The boxes follow record 2, `b2`\./);
		assert.match(notes[0], /The records are synthetic\. Other records can go another way\./);
	});

	it('fills the boxes with the record that the commits treat differently, or with why it is not there', () => {
		const { before, after } = recordedOf(ORDER_FLOW, PRINTED).fill(ORDER_FLOW);
		const data = ['{', '  "id": "b2",', '  "total": 12', '}'];

		assert.deepEqual(
			[...before.nodes, after.nodes[0]].map(({ sample }) => sample),
			[data, data, data],
		);
		assert.deepEqual(after.nodes[1].sample, ['✕ Refused', 'no <address>']);
	});

	it('fills the box of what is read beside the records with its file', () => {
		const data = {
			...ORDER_FLOW,
			after: {
				...ORDER_FLOW.after,
				nodes: [...ORDER_FLOW.after.nodes, { id: 'rules', label: 'Rules', shape: 'document', kind: 'new' }],
			},
			recorded: {
				...ORDER_FLOW.recorded,
				reads: [{ box: 'rules', path: 'demo/rules.txt', text: 'address 1..1\n', why: 'x' }],
			},
		};

		assert.deepEqual(recordedOf(data, PRINTED).fill(data).after.nodes[2].sample, ['address 1..1']);
	});

	it('draws a lane for each record on both commits, and says the same in words', () => {
		const { lanes } = recordedOf(withStage('after', 'sorted'), PRINTED);

		assert.match(lanes, /aria-label="Before: a1 gets through as it is, b2 gets through as it is"/);
		assert.match(lanes, /aria-label="After: a1 gets through as it is, b2 refused"/);
		assert.match(lanes, /Before: there is no such stage\./);
		assert.match(lanes, /The underlined ones are treated differently at some stage\./);
		assert.match(lanes, /1 out<br>1 refused/);
	});

	it('links a stage to its lines on the commit that has it', () => {
		for (const [side, sha] of [
			['after', PULL.headSha],
			['before', PULL.baseSha],
		]) {
			const { lanes } = recordedOf(withStage(side, 'sorted'), PRINTED);

			assert.match(lanes, new RegExp(`blob/${sha}/other\\.cjs#L1-L2`), side);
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
