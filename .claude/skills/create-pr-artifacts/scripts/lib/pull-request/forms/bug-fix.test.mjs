import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, problemsOf } from '../../../test-support/forms.mjs';

const FIX = GOOD['bug-fix'];
const [CASE] = FIX.cases;
const problemsWith = async (changes) => (await problemsOf({ 'bug-fix': { ...FIX, ...changes } })).join('\n');

describe('the form of a bug fix', () => {
	it('says what is right, in the way that fits how it is played', async () => {
		const { page: _, ...asked } = CASE;
		const command = { ...asked, command: 'node cli.js' };

		assert.equal(await problemsWith({ cases: [{ ...command, expect: { has: 'total 3', exit: 0 } }] }), '');
		assert.equal(
			await problemsWith({ cases: [{ ...asked, requests: [{ call: 'GET /a' }], expect: { status: 200 } }] }),
			'',
		);
		assert.match(
			await problemsWith({ cases: [{ ...command, expect: { shows: 'nav' } }] }),
			/shows: is not a known/,
		);
		assert.match(
			await problemsWith({ cases: [{ ...command, expect: undefined }] }),
			/by at least one of has, lacks, exit/,
		);
		assert.match(await problemsWith({ cases: [{ ...command, expect: {} }] }), /expect: is missing/);
		assert.match(await problemsWith({ cases: [{ ...command, expect: { exit: '0' } }] }), /exit: must be a whole/);
	});

	it('reads the cause on the base commit and the fix on the head commit', async () => {
		assert.match(
			await problemsWith({ cause: { ...FIX.cause, lines: [1, 2] } }),
			/cause\.lines: ends at 2, but a\.ts has 1 lines/,
		);
		assert.match(
			await problemsWith({ fix: { ...FIX.fix, file: 'gone.ts' } }),
			/fix\.file: gone\.ts is not in the head/,
		);
		assert.match(await problemsWith({ cause: { ...FIX.cause, text: '' } }), /cause\.text: needs text/);
	});

	it('names the test that guards it, or says that there is none', async () => {
		assert.match(await problemsWith({ guard: undefined }), /guard: is missing: .* or write null/);
		assert.match(
			await problemsWith({ guard: { text: 'x', file: 'no.ts', lines: [1, 1] } }),
			/no\.ts is not in the head/,
		);
	});
});
