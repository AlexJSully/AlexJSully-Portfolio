import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ARCHITECTURE, CHANGE, RECORDED, STAGE, problemsOf } from '../../../test-support/forms.mjs';
import { stagesOf } from './recorded.mjs';

const { data: DATA } = ARCHITECTURE;
const [A, B] = DATA.after.nodes;
const GONE = { ...A, id: 'old', kind: 'removed' };
const SINK = { ...STAGE, box: 'b', role: 'sink' };

const problemsWith = async (recorded, data = {}, change = CHANGE) =>
	(await problemsOf({ change, architecture: { ...ARCHITECTURE, data: { ...DATA, ...data, recorded } } })).join('\n');
const problemsWithStages = (...stages) => problemsWith({ ...RECORDED, stages });

describe('the form of recorded records', () => {
	it('is asked for only when the change names data, and takes a reason in its place', async () => {
		assert.match(
			await problemsWith(undefined),
			/^architecture\.data\.recorded: is missing: `data` in `change` names orders/,
		);
		assert.equal(await problemsWith(undefined, {}, { ...CHANGE, data: [] }), '');
		assert.equal(await problemsWith({ skip: 'Only a phone holds it.' }), '');
		assert.match(await problemsWith({ skip: '' }), /recorded\.skip: needs text/);
		assert.match(await problemsWith('no'), /recorded: must be its form, or \{"skip": "the reason"\}/);
	});

	it('takes a stage that only one commit has, with lines of that commit', async () => {
		const before = { ...DATA.before, nodes: [...DATA.before.nodes, GONE] };
		const old = { box: 'old', role: 'check', file: 'gone.ts', lines: [1, 1] };

		assert.equal(await problemsWith({ ...RECORDED, stages: [STAGE, old, SINK] }, { before }), '');
		assert.match(
			await problemsWith({ ...RECORDED, stages: [STAGE, { ...old, file: 'new.ts' }] }, { before }),
			/stages\[1\]\.file/,
		);
	});

	it('refuses stages that are no box, cannot be told apart, or have no role', async () => {
		assert.match(await problemsWithStages(STAGE), /stages: has 1 items, and 2 to 8/);
		assert.match(await problemsWithStages(STAGE, STAGE), /stages\[1\]\.box: "a" is used twice/);
		assert.match(
			await problemsWithStages(STAGE, { ...SINK, box: 'c' }),
			/stages\[1\]\.box: "c" is not the id of a box in the data diagram/,
		);
		assert.match(await problemsWithStages(STAGE, { ...SINK, role: 'x' }), /role: must be one of source, /);
	});

	it('refuses a box whose id a printed line cannot hold', async () => {
		const nodes = [A, { ...B, id: 'b 2' }];
		const side = { nodes, edges: [] };

		assert.match(
			await problemsWith(
				{ ...RECORDED, stages: [STAGE, { ...SINK, box: 'b 2' }] },
				{ before: side, after: side },
			),
			/stages\[1\]\.box: must be a short name/,
		);
	});
});

describe('stagesOf', () => {
	it('takes the words from the boxes, and says which commit alone has a stage', () => {
		const old = { ...STAGE, box: 'old' };
		const data = {
			before: { nodes: [{ ...A, label: 'Old name' }, GONE] },
			after: { nodes: [{ ...A, label: 'New name', detail: 'Reads.' }, B] },
			recorded: { stages: [STAGE, old, SINK] },
		};

		assert.deepEqual(
			stagesOf(data).map(({ id, label, note, only }) => [id, label, note, only]),
			[
				['a', 'New name', 'Reads.', undefined],
				['old', 'A', undefined, 'base'],
				['b', 'B', undefined, 'head'],
			],
		);
	});
});
