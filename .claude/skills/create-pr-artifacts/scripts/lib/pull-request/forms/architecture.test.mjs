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

describe('the architecture form', () => {
	it('needs no terms and no data', async () => {
		assert.deepEqual(await problemsWith({ terms: undefined, data: undefined }), []);
	});

	for (const [what, problems, expected] of [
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
			'data that does not change',
			() => problemsWithData({ records: [{ ...USER, after: USER.before }] }),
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
			nodes: [...DATA.after.nodes, { id: 'c', label: 'C', kind: 'new' }],
			edges: [{ from: 'a', to: 'c', record: 'user' }],
		};

		assert.deepEqual(await problemsWithData({ after, records: [{ ...USER, after: USER.before }] }), []);
	});
});
