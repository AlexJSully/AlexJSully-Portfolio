import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { endsInError, playsOf } from './caller-runs.mjs';

describe('endsInError', () => {
	it('reads the exit code of a command, of which one that was stopped has none', () => {
		assert.equal(endsInError({ text: '', exit: 0 }), false);
		assert.equal(endsInError({ text: '', exit: 1 }), true);
		assert.equal(endsInError({ text: '', exit: null }), true);
	});

	it('reads every answer to requests, of which one that never came is 0', () => {
		assert.equal(endsInError({ text: '', statuses: [200, 302] }), false);
		assert.equal(endsInError({ text: '', statuses: [200, 404] }), true);
		assert.equal(endsInError({ text: '', statuses: [0] }), true);
	});
});

describe('playsOf', () => {
	it('returns the unchanged code before the edited one, and nothing for a reason', () => {
		const [unchanged, edited] = [{ command: 'a', answers: [{ call: 'GET /' }] }, { command: 'b' }];

		assert.deepEqual(playsOf({ unchanged, edited }), [unchanged, { command: 'b', answers: [] }]);
		assert.deepEqual(playsOf({ notRun: 'x' }), []);
		assert.deepEqual(playsOf(undefined), []);
	});
});
