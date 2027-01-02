import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, problemsOf } from '../../../test-support/forms.mjs';

const FIX = GOOD['bug-fix'];
const [CASE] = FIX.cases;
const problemsWith = async (changes) => (await problemsOf({ 'bug-fix': { ...FIX, ...changes } })).join('\n');

describe('the form of a bug fix', () => {
	it('says what is right, in the way that fits how it is played', async () => {
		const { page: _, ...rest } = CASE;
		const asked = { ...rest, data: { skip: 'It fails for any data.[^report]' } };
		const command = { ...asked, command: 'node cli.js' };
		const { why } = CASE.expect;

		assert.equal(await problemsWith({ cases: [{ ...command, expect: { has: 'total 3', exit: 0, why } }] }), '');
		assert.equal(
			await problemsWith({ cases: [{ ...asked, requests: [{ call: 'GET /a' }], expect: { status: 200, why } }] }),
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

	it('says what can be expected when the way to play it is missing, and refuses a list for a text', async () => {
		const { page, ...unplayed } = CASE;

		assert.ok(page);
		assert.match(
			await problemsWith({ cases: [{ ...unplayed, expect: { why: 'The report.[^report]' } }] }),
			/expect: is missing: say what is right, by at least one of has, lacks, exit, status, shows, hides/,
		);
		assert.match(
			await problemsWith({ cases: [{ ...CASE, expect: { ...CASE.expect, shows: ['nav'] } }] }),
			/expect\.shows: must be one text, and not a list/,
		);
	});

	it('names a source for what is right, which is not the run itself', async () => {
		const problemsOfWhy = (why) => problemsWith({ cases: [{ ...CASE, expect: { shows: 'nav', why } }] });

		assert.match(await problemsOfWhy(undefined), /expect\.why: needs text/);
		assert.match(await problemsOfWhy('It has to open.'), /expect\.why: ends without a source/);
		assert.match(await problemsOfWhy('It has to open.[^run]'), /expect\.why: ends without a source/);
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

	it('shows the same stretch of a file before and after, so that no line looks added that is not', async () => {
		assert.match(
			await problemsWith({ fix: { ...FIX.fix, lines: [2, 2] } }),
			/fix\.lines: starts or ends elsewhere than `cause\.lines`.* \[1, 1\] for `cause` and \[1, 2\] for `fix`/,
		);
		assert.equal(await problemsWith({ fix: { ...FIX.fix, file: 'user.ts', lines: [1, 1] } }), '');
	});

	it('names the test that guards it, or says that there is none', async () => {
		assert.match(await problemsWith({ guard: undefined }), /guard: is missing: .* or write null/);
		assert.match(
			await problemsWith({ guard: { text: 'x', file: 'no.ts', lines: [1, 1] } }),
			/no\.ts is not in the head/,
		);
	});
});
