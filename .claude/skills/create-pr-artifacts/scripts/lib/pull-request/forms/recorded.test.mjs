import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ARCHITECTURE, RECORDED, STAGE, problemsOf } from '../../../test-support/forms.mjs';
import { filesOf, readsOf, stagesOf } from './recorded.mjs';

const { data: DATA } = ARCHITECTURE;
const [A, B] = DATA.after.nodes;
const GONE = { ...A, id: 'old', kind: 'removed' };
const SINK = { ...STAGE, box: 'b', role: 'sink' };

const [ONE, TWO] = RECORDED.inputs;

const problemsWith = async (recorded, data = {}) =>
	(await problemsOf({ architecture: { ...ARCHITECTURE, data: { ...DATA, ...data, recorded } } })).join('\n');
const problemsWithInput = (changes) => problemsWith({ ...RECORDED, inputs: [{ ...ONE, ...changes }, TWO] });
const problemsWithStages = (...stages) => problemsWith({ ...RECORDED, stages });

describe('the form of recorded records', () => {
	it('is needed, because nothing else says what a box holds', async () => {
		assert.match(
			await problemsWith(undefined),
			/^architecture\.data\.recorded: is missing: a diagram of the data shows/,
		);
		assert.match(await problemsWith({ skip: 'Only a phone holds it.' }), /recorded\.skip: is not a known field/);
		assert.match(await problemsWith('no'), /recorded: must be its form/);
	});

	it('wants two records or more, each valid in its format, with its name and a source', async () => {
		assert.equal(await problemsWithInput({ path: 'demo/a1.fsh', text: 'Instance: a1' }), '');
		assert.match(await problemsWith({ ...RECORDED, inputs: [ONE] }), /inputs: has 1 items, and 2 to 6/);
		assert.match(await problemsWithInput({ text: '{"id":' }), /inputs\[0\]\.text: is not JSON/);
		assert.match(
			await problemsWithInput({ name: 'b1' }),
			/name: is not what `id` holds in the record, which is "a1"/,
		);
		assert.match(await problemsWithInput({ why: 'It is valid.' }), /why: ends without a source/);
		assert.match(await problemsWithInput({ why: 'It is valid.[^run]' }), /why: ends without a source/);
		assert.match(
			await problemsWithInput({ text: `{"id":"a1"${'\n'.repeat(41)}}` }),
			/text: has more than 40 lines/,
		);
		assert.match(await problemsWithInput({ path: TWO.path }), /recorded: writes two files at demo\/a2\.json/);
		assert.match(
			await problemsWith({ ...RECORDED, inputs: [ONE, TWO, { ...TWO, path: 'demo/other.json' }] }),
			/inputs\[2\]\.name: "a2" is used twice/,
		);
	});

	it('calls a field missing only where the record lacks it', async () => {
		const text = '{"id":"a1","address":{"city":"Exampleton"}}';

		assert.equal(await problemsWithInput({ text, lacks: ['total', 'address.street'] }), '');
		assert.match(await problemsWithInput({ text, lacks: ['address'] }), /lacks\[0\]: "address" is in the record/);
		assert.match(await problemsWithInput({ text, lacks: ['address.city'] }), /"address\.city" is in the record/);

		const listed = JSON.stringify({ id: 'a1', names: [{ family: 'Test' }, { given: ['One'] }] });

		assert.match(
			await problemsWithInput({ text: listed, lacks: ['names.given'] }),
			/"names\.given" is in the record/,
			'a field of something in a list is there as well',
		);
		assert.equal(await problemsWithInput({ text: listed, lacks: ['names.prefix'] }), '');
	});

	it('shows data at every box: a stage, or what the code reads beside the records', async () => {
		const rules = { ...B, id: 'rules', label: 'Rules', kind: 'new' };
		const after = { ...DATA.after, nodes: [...DATA.after.nodes, rules] };
		const read = { box: 'rules', path: 'demo/rules.txt', text: 'total: required', why: 'It is read.[^menu]' };

		assert.match(await problemsWith(RECORDED, { after }), /recorded: shows no data in "rules": make each a stage/);
		assert.equal(await problemsWith({ ...RECORDED, reads: [read] }, { after }), '');
		assert.match(
			await problemsWith({ ...RECORDED, reads: [{ ...read, box: 'b' }] }, { after }),
			/reads\[0\]\.box: "b" is used twice/,
		);
		assert.match(
			await problemsWith({ ...RECORDED, reads: [{ ...read, box: 'zz' }] }),
			/reads\[0\]\.box: "zz" is not the id of a box in the data diagram/,
		);
	});

	it('takes one command for both commits, or one for each', async () => {
		const command = { before: 'node demo/run.mjs', after: 'node demo/run.mjs --rules demo/rules.txt' };

		assert.equal(await problemsWith({ ...RECORDED, command }), '');
		assert.match(await problemsWith({ ...RECORDED, command: { after: 'x' } }), /command\.before: /);
	});

	it('takes a stage that only one commit has, with lines of that commit', async () => {
		const before = { ...DATA.before, nodes: [...DATA.before.nodes, GONE] };
		const old = { box: 'old', role: 'check', file: 'gone.ts', lines: [1, 1] };

		assert.equal(await problemsWith({ ...RECORDED, stages: [STAGE, old, SINK] }, { before }), '');
		assert.match(
			await problemsWith({ ...RECORDED, stages: [STAGE, { ...old, file: 'new.ts' }, SINK] }, { before }),
			/stages\[1\]\.file/,
		);
	});

	it('refuses a first stage that only one commit has', async () => {
		const before = { ...DATA.before, nodes: [...DATA.before.nodes, GONE] };
		const first = { box: 'old', role: 'source', file: 'gone.ts', lines: [1, 1] };

		assert.match(
			await problemsWith({ ...RECORDED, stages: [first, { ...STAGE, role: 'store' }, SINK] }, { before }),
			/stages\[0\]\.box: is only on one side/,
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
		assert.match(await problemsWithStages({ ...STAGE, role: 'store' }, SINK), /the first stage is the source/);
		assert.match(await problemsWithStages(STAGE, { ...SINK, role: 'source' }), /no other one is/);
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

describe('readsOf', () => {
	it('names the box of what is read, and says which commit alone has it', () => {
		const box = (id) => ({ id, label: id });
		const reads = ['both', 'gone', 'fresh'].map((id) => ({ box: id, path: id, text: id, why: 'x' }));
		const data = {
			before: { nodes: [box('both'), box('gone')] },
			after: { nodes: [box('both'), box('fresh')] },
			recorded: { reads },
		};

		assert.deepEqual(
			readsOf(data),
			reads.map((read, index) => ({ ...read, label: read.box, only: [undefined, 'base', 'head'][index] })),
		);
		assert.deepEqual(readsOf({ recorded: {} }), []);
	});
});

describe('filesOf', () => {
	it('returns the records, what is read beside them, and the program', () => {
		const file = (path) => ({ path, text: path });

		assert.deepEqual(
			filesOf({ inputs: [{ ...file('in.json'), name: 'a' }], reads: [file('rules')], files: [file('run.mjs')] }),
			[file('in.json'), file('rules'), file('run.mjs')],
		);
		assert.deepEqual(filesOf(undefined), []);
	});
});
