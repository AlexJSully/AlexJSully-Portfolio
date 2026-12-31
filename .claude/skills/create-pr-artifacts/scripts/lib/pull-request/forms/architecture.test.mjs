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

/** Returns one of the two sides of the record of the data, changed in part. */
const withFields = (side, changes) => ({ records: [{ ...USER, [side]: { ...USER[side], ...changes } }] });

describe('the architecture form', () => {
	it('asks what comes out in the end on each side, which has to differ', async () => {
		assert.match(
			(await problemsWith({ result: undefined })).join('\n'),
			/architecture\.result\.before: needs text/,
		);
		assert.match(
			(await problemsWith({ result: { before: 'It opens.[^menu]', after: 'It  opens.[^menu]' } })).join('\n'),
			/architecture\.result\.after: says the same as `before`/,
		);
		assert.match(
			(await problemsWith({ result: { before: 'Nothing.', after: 'It opens.[^menu]' } })).join('\n'),
			/architecture\.result\.before: ends without a source/,
		);
	});

	it('knows no field that the page would leave out in silence', async () => {
		assert.match(
			(await problemsWith({ after: { ...ARCHITECTURE.after, points: ['Less.[^menu]'] } })).join('\n'),
			/architecture\.after\.points: is not a known field/,
		);
	});

	it('refuses null in place of the files of a part', async () => {
		assert.match(
			(await problemsWith(withPart({ files: null }))).join('\n'),
			/after\.nodes\[0\]\.files: must be a list/,
		);
	});

	it('takes a reason in place of the data', async () => {
		const walk = ARCHITECTURE.walk.map(({ dataStep: _dataStep, ...step }) => step);

		assert.deepEqual(await problemsWith({ walk, data: { skip: 'It only renames.[^menu]' } }), []);
		assert.match(
			(await problemsWith({ walk, data: { skip: 'It only renames.' } })).join('\n'),
			/architecture\.data\.skip: ends without a source/,
		);
	});

	it('leaves what a box holds to the run, and takes no data that is typed', async () => {
		const typed = (more) => ({ ...DATA.after, nodes: DATA.after.nodes.map((node) => ({ ...node, ...more })) });

		assert.match(
			(await problemsWithData({ after: typed({ sample: ['id: 7'] }) })).join('\n'),
			/data\.after\.nodes\[0\]\.sample: is not a known field/,
		);
		assert.match(
			(await problemsWithData({ walk: [{ ...DATA.walk[0], findings: [] }] })).join('\n'),
			/data\.walk\[0\]\.findings: is not a known field/,
		);
	});

	it('takes only boxes that hold data, because a program is none', async () => {
		for (const shape of ['function', 'process', 'server', 'screen']) {
			const nodes = [{ ...DATA.after.nodes[0], shape }, DATA.after.nodes[1]];

			assert.match(
				(await problemsWithData({ after: { ...DATA.after, nodes } })).join('\n'),
				/data\.after\.nodes\[0\]\.shape: must be one of object, document, documents, database, disk, queue/,
			);
		}
	});

	it('looks for each field in the lines that define the record on its commit', async () => {
		const [field] = USER.after.fields;

		assert.match(
			(await problemsWithData(withFields('after', { fields: [{ ...field, name: 'phone' }] }))).join('\n'),
			/after\.fields\[0\]\.name: "phone" is not in lines 1 to 1 of user\.ts/,
		);
		assert.match(
			(await problemsWithData(withFields('before', { file: 'new.ts' }))).join('\n'),
			/before\.file: new\.ts is not in the base commit/,
		);
		assert.deepEqual(
			await problemsWithData(withFields('after', { fields: [{ ...field, name: 'user.email' }] })),
			[],
		);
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
			'null in place of the records, which may only be left out',
			() => problemsWithData({ records: null }),
			/architecture\.data\.records: must be a list/,
		],
		[
			'a part that differs without a reason on either side',
			() => problemsWith(withPart({ why: '' })),
			/after\.nodes\[0\]\.why: says nothing, though the part is changed/,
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
			() => problemsWithData({ records: [{ ...USER, before: null }] }),
			/data\.before\.edges\[0\]\.record: "user" has no fields before/,
		],
		[
			'an earlier name that no field had',
			() =>
				problemsWithData({
					...withFields('after', { fields: [{ name: 'email', type: 'string', was: 'post' }] }),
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
			() => problemsWith({ data: { skip: 'It only renames.[^menu]' } }),
			/walk\[0\]\.dataStep: names a step of the data, but there is no data diagram/,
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

		assert.deepEqual(
			await problemsWith({
				before: { ...ARCHITECTURE.before, nodes: [removed, other] },
				...withPart({ kind: 'new' }),
			}),
			[],
		);
	});

	it('takes a file without its lines', async () => {
		assert.deepEqual(await problemsWith(withPart({ files: [{ path: 'a.ts' }] })), []);
	});
});
