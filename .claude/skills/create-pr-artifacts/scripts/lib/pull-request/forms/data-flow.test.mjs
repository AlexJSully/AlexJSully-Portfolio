import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, STAGE, problemsOf } from '../../../test-support/forms.mjs';

const FLOW = GOOD['data-flow'];
const problemsWith = async (...stages) => (await problemsOf({ 'data-flow': { ...FLOW, stages } })).join('\n');

describe('the form of a data flow', () => {
	it('takes stages that only one commit has, with lines of that commit', async () => {
		const gone = { ...STAGE, id: 'old', file: 'gone.ts', lines: [1, 1], only: 'base' };

		assert.equal(await problemsWith(STAGE, gone), '');
		assert.match(await problemsWith(STAGE, { ...gone, only: undefined }), /gone\.ts is not in the head commit/);
		assert.match(await problemsWith(STAGE, { ...gone, only: 'both' }), /only: must be base or head/);
	});

	it('refuses stages that cannot be told apart or read', async () => {
		assert.match(await problemsWith(STAGE), /stages: has 1 items, and 2 to 8/);
		assert.match(await problemsWith(STAGE, STAGE), /stages\[1\]\.id: "read" is used twice/);
		assert.match(await problemsWith(STAGE, { ...STAGE, id: 'a b' }), /id: must be a short name/);
		assert.match(await problemsWith(STAGE, { ...STAGE, id: 'b', role: 'x' }), /role: must be one of source, /);
		assert.match(await problemsWith(STAGE, { ...STAGE, id: 'b', note: '' }), /note: needs text/);
	});
});
