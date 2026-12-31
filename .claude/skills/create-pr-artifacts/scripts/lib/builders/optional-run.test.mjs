import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CliError } from '../core/cli-error.mjs';
import { runIfPossible } from './optional-run.mjs';

const refuse = (error) => async () => {
	throw error;
};
const FORM = { rest: { summary: 'x.[^code]' }, missing: 'nothing was recorded' };

describe('runIfPossible', () => {
	it('gives the running application, or the reason why the code does not run', async () => {
		assert.deepEqual(await runIfPossible(async () => 'live', FORM), { live: 'live' });
		assert.deepEqual(await runIfPossible(refuse(new CliError('not approved')), FORM), { reason: 'not approved' });
	});

	it('refuses a sentence that rests on a run that is not there', async () => {
		await assert.rejects(
			runIfPossible(refuse(new CliError('not approved', 4)), { ...FORM, rest: { summary: 'x.[^run]' } }),
			(error) =>
				error.exitCode === 4 &&
				error.message === 'a sentence names [^run], and nothing was recorded: not approved',
		);
	});

	it('hides no mistake of the scripts', async () => {
		await assert.rejects(runIfPossible(refuse(new TypeError('broken')), FORM), TypeError);
	});
});
