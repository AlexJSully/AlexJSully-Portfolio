import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METHOD, NOTE, problemsOf } from '../../../test-support/forms.mjs';

const problemsWith = (change) =>
	problemsOf({ performance: { note: NOTE, timing: [{ name: 'x', command: 'make', ...METHOD, ...change }] } });

describe('an input', () => {
	it('is made up, is real with a file that is there, or is nothing', async () => {
		for (const change of [
			{ madeUp: true },
			{ madeUp: true, inputFiles: ['data/orders.json'] },
			{ madeUp: false, inputFiles: ['data/orders.json'] },
			{ madeUp: null },
		]) {
			assert.deepEqual(await problemsWith(change), []);
		}
	});

	for (const [what, change, expected] of [
		[
			'an input that says nothing of where it is from',
			{ madeUp: undefined },
			/madeUp: must be true for made-up input/,
		],
		['a real input without a file', { madeUp: false }, /inputFiles: names no file: real input is in a file/],
		[
			'a real input that is not there',
			{ madeUp: false, inputFiles: ['x.json'] },
			/x\.json is not in the head commit/,
		],
		[
			'a file outside the project',
			{ madeUp: false, inputFiles: ['../x'] },
			/must be a path from the repository's root/,
		],
		['files where nothing is read', { inputFiles: ['a.ts'] }, /madeUp: says that nothing is read/],
	]) {
		it(`refuses ${what}`, async () => {
			const problems = await problemsWith(change);

			assert.equal(problems.length, 1, problems.join('\n'));
			assert.match(problems[0], expected);
		});
	}
});
