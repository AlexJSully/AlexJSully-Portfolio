import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Checker } from './checker.mjs';
import { checkOutcome } from './outcome.mjs';

const FILES = [
	{ path: 'demo/now.mjs', text: "load('a')" },
	{ path: 'demo/edited.mjs', text: "loadGuide('a')" },
];
const EDIT = {
	notice: 'build',
	find: 'load',
	use: 'loadGuide',
	outcome: { unchanged: { command: 'node demo/now.mjs' }, edited: { command: 'node demo/edited.mjs' } },
};
const RESULT = { notice: 'result', find: 'load', outcome: { unchanged: EDIT.outcome.unchanged } };

/** Returns the problems of the outcome of an entry. */
function problemsOf(entry, files = FILES) {
	const check = new Checker();

	checkOutcome(check, entry, 'at', { files, services: [{ name: 'Rates' }] });

	return check.problems;
}

describe('checkOutcome', () => {
	it('takes the code of a caller as it is and after the edit, as a command or as requests', () => {
		assert.deepEqual(problemsOf(EDIT), []);
		assert.deepEqual(problemsOf(RESULT), []);
		assert.deepEqual(
			problemsOf({
				...RESULT,
				find: '/v1/guides',
				outcome: { unchanged: { requests: [{ call: 'GET /v1/guides' }] } },
			}),
			[],
		);
	});

	it('takes a reason in place of a run, and nothing beside it', () => {
		assert.deepEqual(problemsOf({ ...EDIT, outcome: { notRun: 'It needs a licence.' } }), []);
		assert.match(problemsOf({ ...EDIT, outcome: { notRun: '' } })[0], /^at\.notRun: needs text/);
		assert.match(
			problemsOf({ ...EDIT, outcome: { ...EDIT.outcome, notRun: 'x' } })[0],
			/^at\.unchanged: is not a known field/,
		);
	});

	it('says what is missing', () => {
		assert.match(problemsOf({ ...EDIT, outcome: undefined })[0], /^at: is missing.*notRun/);
		assert.match(problemsOf({ ...EDIT, outcome: {} })[0], /^at\.unchanged: is missing/);
		assert.match(problemsOf({ ...EDIT, outcome: RESULT.outcome })[0], /^at\.edited: is missing/);
	});

	it('refuses an edit where the same code stays', () => {
		assert.match(
			problemsOf({ ...RESULT, outcome: EDIT.outcome })[0],
			/^at\.edited: is for code that has to change; leave it out/,
		);
	});

	it('refuses a command for each commit, because the code of a caller is the same on both', () => {
		const command = { before: 'node demo/now.mjs', after: 'node demo/edited.mjs' };

		assert.match(problemsOf({ ...RESULT, outcome: { unchanged: { command } } })[0], /^at\.unchanged\.command: /);
	});

	it('refuses a page, which no code of a caller is', () => {
		const page = { path: '/', steps: [] };

		assert.match(problemsOf({ ...RESULT, outcome: { unchanged: { page } } })[0], /page: is not a known field/);
	});

	it('refuses a run that does not use what the entry is about', () => {
		const swapped = { unchanged: EDIT.outcome.edited, edited: EDIT.outcome.unchanged };

		assert.deepEqual(problemsOf({ ...EDIT, outcome: swapped }), [
			'at.unchanged: does not hold "load", which is what this entry is about; let it do what `calls.before` does',
			'at.edited: does not hold "loadGuide", which is what goes in its place; let it do what `calls.after` does',
		]);
		assert.deepEqual(problemsOf(EDIT, [{ path: 'demo/other.mjs', text: "load('a'); loadGuide('a')" }]), []);
	});
});
