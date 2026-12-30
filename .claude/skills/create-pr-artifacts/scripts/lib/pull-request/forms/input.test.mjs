import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METHOD, NOTE, problemsOf } from '../../../test-support/forms.mjs';

const problemsWith = (change) =>
	problemsOf({ performance: { note: NOTE, timing: [{ name: 'x', command: 'make', ...METHOD, ...change }] } });

describe('an input', () => {
	it('is synthetic, is the code of the project in a file that is there, or is nothing', async () => {
		for (const change of [
			{ synthetic: true },
			{ synthetic: true, inputFiles: ['data/orders.json'] },
			{ synthetic: false, inputFiles: ['a.ts'] },
			{ synthetic: null },
		]) {
			assert.deepEqual(await problemsWith(change), []);
		}
	});

	for (const [what, change, expected] of [
		[
			'an input that says nothing of where it is from',
			{ synthetic: undefined },
			/synthetic: must be true for synthetic data/,
		],
		['the code of the project without a file', { synthetic: false }, /inputFiles: names no file: name the code/],
		[
			'a file of records, which can be those of a person',
			{ synthetic: false, inputFiles: ['data/visits.csv'] },
			/data\/visits\.csv holds records; write synthetic ones of the same form/,
		],
		['code that is not there', { synthetic: false, inputFiles: ['x.json'] }, /x\.json is not in the head commit/],
		[
			'a file outside the project',
			{ synthetic: false, inputFiles: ['../x'] },
			/must be a path from the repository's root/,
		],
		['files where nothing is read', { inputFiles: ['a.ts'] }, /synthetic: says that nothing is read/],
	]) {
		it(`refuses ${what}`, async () => {
			const problems = await problemsWith(change);

			assert.equal(problems.length, 1, problems.join('\n'));
			assert.match(problems[0], expected);
		});
	}
});
