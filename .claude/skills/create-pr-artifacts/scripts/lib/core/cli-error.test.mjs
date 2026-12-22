import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CliError, EXIT, describeError } from './cli-error.mjs';

describe('describeError', () => {
	it('prints only the message of a problem the caller can act on, with its exit code', () => {
		const error = new CliError('gh is not signed in. Run: gh auth login', EXIT.missingTool);

		assert.deepEqual(describeError(error), {
			message: 'Error: gh is not signed in. Run: gh auth login',
			exitCode: 3,
		});
	});

	it('exits 1 when a CliError names no code', () => {
		assert.equal(describeError(new CliError('failed')).exitCode, 1);
	});

	it('keeps the stack trace of an unexpected error', () => {
		const { message, exitCode } = describeError(new TypeError('x is undefined'));

		assert.match(message, /TypeError: x is undefined\n\s+at /);
		assert.equal(exitCode, 1);
	});

	it('prints a thrown value that is not an error', () => {
		assert.equal(describeError('plain text').message, 'plain text');
	});
});
