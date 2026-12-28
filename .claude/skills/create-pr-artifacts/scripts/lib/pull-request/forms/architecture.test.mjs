import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ARCHITECTURE, problemsOf } from '../../../test-support/forms.mjs';

const { data: DATA } = ARCHITECTURE;
const [STEP] = ARCHITECTURE.walk;
const [USER] = DATA.records;

const problemsWith = (changes) => problemsOf({ architecture: { ...ARCHITECTURE, ...changes } });
const problemsWithData = (changes) => problemsWith({ data: { ...DATA, ...changes } });

/** Returns the parts after the change, with the first one replaced in part. */
const withPart = (changes) => ({
	after: {
		...ARCHITECTURE.after,
		nodes: [{ ...ARCHITECTURE.after.nodes[0], ...changes }, ARCHITECTURE.after.nodes[1]],
	},
});

/** Returns a side of the data with the sample of one box replaced. */
const withSample = (graph, index, sample) => ({
	...graph,
	nodes: graph.nodes.map((node, position) => (position === index ? { ...node, sample } : node)),
});

describe('the architecture form', () => {
	it('needs no terms, and takes a reason in place of the data', async () => {
		const walk = ARCHITECTURE.walk.map(({ dataStep: _dataStep, ...step }) => step);

		assert.deepEqual(await problemsWith({ terms: undefined, walk, data: { skip: 'It only renames.' } }), []);
	});

	it('takes data that is read differently, though no field, box or arrow changes', async () => {
		const edges = [{ from: 'a', to: 'b' }];
		const before = { ...DATA.before, edges };
		const after = { ...withSample(DATA.after, 1, ['saved: no', 'error: line 3']), edges };

		assert.deepEqual(await problemsWithData({ before, after, records: undefined }), []);
	});

	it('counts lines that are split another way as a change of the data', async () => {
		const edges = [{ from: 'a', to: 'b' }];
		const before = { ...withSample(DATA.before, 1, ['a > b']), edges };
		const after = { ...withSample(DATA.after, 1, ['a', 'b']), edges };

		assert.deepEqual(await problemsWithData({ before, after, records: undefined }), []);
	});

	it('takes a line of a sample that just fits, with wide characters or without', async () => {
		for (const line of ['x'.repeat(36), '\u6f22'.repeat(18), '\u{20000}'.repeat(18)]) {
			assert.deepEqual(await problemsWithData({ after: withSample(DATA.after, 1, [line]) }), []);
		}
	});

	it('takes the boxes where the data starts and ends, and only two that exist', async () => {
		assert.deepEqual(await problemsWithData({ ends: { start: 'a', end: 'b' } }), []);
		assert.deepEqual(await problemsWithData({ ends: { start: 'a', end: 'zip' } }), [
			'architecture.data.ends.end: "zip" is not the id of a box in the data diagram',
		]);
		assert.match((await problemsWithData({ ends: { start: 'a', end: 'a' } })).join(), /ends: names one box twice/);
	});

	it('goes on with the other checks when the data is not an object', async () => {
		for (const data of ['unchanged', 5, true, ['skip']]) {
			assert.deepEqual(await problemsWith({ data, title: '' }), [
				'architecture.title: needs text',
				'architecture.data: must be an object: show how the data flows, or write {"skip": "the reason"} when the change treats all data as before',
			]);
		}
	});

	for (const [what, problems, expected] of [
		[
			'null in place of the terms, which may only be left out',
			() => problemsWith({ terms: null }),
			/architecture\.terms: must be a list/,
		],
		[
			'null in place of the records, which may only be left out',
			() => problemsWithData({ records: null }),
			/architecture\.data\.records: must be a list/,
		],
		[
			'two lines of a sample in one item',
			() => problemsWithData({ after: withSample(DATA.after, 1, ['first\nsecond']) }),
			/data\.after\.nodes\[1\]\.sample\[0\]: holds a line break: make each line an item of its own/,
		],
		[
			'a line of a sample with a tab, which the picture shows as one space',
			() => problemsWithData({ after: withSample(DATA.after, 1, ['first', '\tsecond']) }),
			/data\.after\.nodes\[1\]\.sample\[1\]: holds a tab: indent with spaces/,
		],
		[
			'a line of wide characters that does not fit in its box',
			() =>
				problemsWithData({
					after: withSample(DATA.after, 1, ['\u6f22'.repeat(18), 'id: ' + '\u6f22'.repeat(17)]),
				}),
			/data\.after\.nodes\[1\]\.sample\[1\]: takes the room of 38 characters, and the limit is 36, because a Chinese, Japanese or Korean character counts as two/,
		],
		[
			'a part that differs without a reason on either side',
			() => problemsWith(withPart({ why: '' })),
			/after\.nodes\[0\]\.why: says nothing, though the part is new/,
		],
		[
			'code that is not in the head commit',
			() => problemsWith(withPart({ files: [{ path: 'gone.ts', lines: [1, 1] }] })),
			/files\[0\]\.path: gone\.ts is not in the head commit; name removed code on the part in `before`/,
		],
		[
			'lines past the end of a file',
			() => problemsWith(withPart({ files: [{ path: 'a.ts', lines: [1, 9] }] })),
			/files\[0\]\.lines: ends at 9, but a\.ts has 2 lines/,
		],
		['no walk', () => problemsWith({ walk: undefined }), /architecture\.walk: must be a list/],
		[
			'a step along no arrow',
			() => problemsWith({ walk: [STEP, { ...STEP, to: 'z' }] }),
			/walk\[1\]: no arrow of `before` or `after` joins "a" and "z"/,
		],
		[
			'a step of the data along no arrow',
			() => problemsWithData({ walk: [DATA.walk[0], { ...DATA.walk[0], to: 'z' }] }),
			/architecture\.data\.walk\[1\]: no arrow of/,
		],
		[
			'a step that does not say what happened before',
			() => problemsWith({ walk: [STEP, { ...STEP, before: '' }] }),
			/walk\[1\]\.before: needs text/,
		],
		[
			'a term without a meaning',
			() => problemsWith({ terms: [{ term: 'Queue' }] }),
			/terms\[0\]\.meaning: needs text/,
		],
		[
			'an arrow that carries no known record',
			() => problemsWithData({ after: { ...DATA.after, edges: [{ from: 'a', to: 'b', record: 'x' }] } }),
			/data\.after\.edges\[0\]\.record: "x" is not the id of a record/,
		],
		[
			'an arrow with an empty record, which is no record at all',
			() => problemsWithData({ after: { ...DATA.after, edges: [{ from: 'a', to: 'b', record: '' }] } }),
			/data\.after\.edges\[0\]\.record: "" is not the id of a record/,
		],
		[
			'an arrow that carries a record its side does not have',
			() => problemsWithData({ records: [{ ...USER, before: null, after: USER.before }] }),
			/data\.before\.edges\[0\]\.record: "user" has no fields before/,
		],
		[
			'an earlier name that no field had',
			() =>
				problemsWithData({
					records: [{ ...USER, after: { fields: [{ name: 'email', type: 'string', was: 'post' }] } }],
				}),
			/after\.fields\[0\]\.was: "post" is not a field of this record before/,
		],
		[
			'data that is left out without a word',
			() => problemsWith({ data: undefined }),
			/architecture\.data: is missing: show how the data flows, or write \{"skip": "the reason"\}/,
		],
		['an empty reason', () => problemsWith({ data: { skip: '' } }), /architecture\.data\.skip: needs text/],
		[
			'data that is shown at one box only',
			() =>
				problemsWithData({
					before: withSample(DATA.before, 1, undefined),
					after: withSample(DATA.after, 1, undefined),
				}),
			/architecture\.data: needs a `sample` in 2 boxes or more/,
		],
		[
			'a line of data that is too long',
			() => problemsWithData({ after: withSample(DATA.after, 0, ['ok', 'x'.repeat(37)]) }),
			/data\.after\.nodes\[0\]\.sample\[1\]: is 37 characters, and the limit is 36/,
		],
		[
			'data in a decision, which has no room for it',
			() =>
				problemsWithData({
					after: {
						...DATA.after,
						nodes: [{ ...DATA.after.nodes[0], shape: 'decision' }, DATA.after.nodes[1]],
					},
				}),
			/data\.after\.nodes\[0\]\.sample: does not fit in a decision/,
		],
		[
			'a part that moves to another boundary under the same id',
			() => {
				const groups = [{ id: 'net', label: 'Network' }];

				return problemsWith({ after: { ...withPart({ group: 'net' }).after, groups } });
			},
			/after\.nodes\[0\]\.group: differs from the group before/,
		],
		[
			'a step that does not say which data belongs to it',
			() => problemsWith({ walk: [STEP, { ...STEP, dataStep: undefined }] }),
			/architecture\.walk\[1\]\.dataStep: must be the number of the step in `data\.walk`.*from 1 to 2, or null/,
		],
		[
			'a step of the data that is not there',
			() => problemsWith({ walk: [STEP, { ...STEP, dataStep: 3 }] }),
			/walk\[1\]\.dataStep: must be the number/,
		],
		[
			'a step of the data when the data is left out',
			() => problemsWith({ data: { skip: 'It only renames.' } }),
			/walk\[0\]\.dataStep: names a step of the data, but there is no data diagram/,
		],
		[
			'data that does not change',
			() => problemsWithData({ records: [{ ...USER, after: USER.before }] }),
			/architecture\.data: shows no change/,
		],
		[
			'data that does not change, though a box is marked as changed',
			() => {
				const nodes = DATA.after.nodes.map((node) => ({ ...node, kind: 'changed' }));

				return problemsWithData({
					after: { ...DATA.after, nodes },
					records: [{ ...USER, after: USER.before }],
				});
			},
			/architecture\.data: shows no change/,
		],
	]) {
		it(`refuses ${what}`, async () => {
			const found = await problems();

			assert.ok(
				found.some((problem) => expected.test(problem)),
				found.join('\n') || 'no problem was found',
			);
		});
	}

	it('takes code of the base commit on a part before the change', async () => {
		const [part, other] = ARCHITECTURE.before.nodes;
		const removed = { ...part, kind: 'removed', why: 'Not needed.', files: [{ path: 'gone.ts', lines: [1, 1] }] };

		assert.deepEqual(await problemsWith({ before: { ...ARCHITECTURE.before, nodes: [removed, other] } }), []);
	});

	it('counts another store in the same place as a change of the data', async () => {
		const [first, ...others] = DATA.after.nodes;
		const after = { ...DATA.after, nodes: [{ ...first, label: 'Another store' }, ...others] };

		assert.deepEqual(await problemsWithData({ after, records: [{ ...USER, after: USER.before }] }), []);
	});

	it('takes a file without its lines', async () => {
		assert.deepEqual(await problemsWith(withPart({ files: [{ path: 'a.ts' }] })), []);
	});

	it('counts another destination as a change of the data', async () => {
		const after = {
			nodes: [...DATA.after.nodes, { id: 'c', label: 'C', shape: 'cloud', kind: 'new' }],
			edges: [{ from: 'a', to: 'c', record: 'user' }],
		};

		assert.deepEqual(await problemsWithData({ after, records: [{ ...USER, after: USER.before }] }), []);
	});
});
