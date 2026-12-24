import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SHOWS, STATE, USED, demoOf, problemsOf } from '../../../test-support/forms.mjs';

const MAKE = { kind: 'cli', command: 'make' };
const PAGE = { kind: 'file', file: 'a.html', steps: USED, shows: { ...SHOWS, files: ['new.ts'] } };
const LOOK = { kind: 'ui', path: '/', steps: STATE.steps, shows: SHOWS };

/** Fails unless one of the problems matches. */
async function assertProblem(scenes, expected) {
	const problems = await problemsOf(demoOf(...scenes));

	assert.ok(
		problems.some((problem) => expected.test(problem)),
		problems.join('\n') || 'no problem was found',
	);
}

describe('the demo form', () => {
	it('accepts a command without `shows` only as preparation for a scene that has it', async () => {
		assert.deepEqual(await problemsOf(demoOf(MAKE, PAGE)), []);
		assert.deepEqual(await problemsOf(demoOf(MAKE, { ...MAKE, shows: SHOWS })), []);
		await assertProblem([MAKE], /demo\.scenes: do not say what they show: add `shows`/);
	});

	it('refuses a page or a file that names no part of the change', async () => {
		await assertProblem([{ ...LOOK, shows: undefined }], /scenes\[0\]\.shows: is missing: name the `change`/);
		await assertProblem([LOOK, { ...LOOK, shows: { files: ['a.ts'] } }], /scenes\[1\]\.shows\.change: needs text/);
		await assertProblem([MAKE, { ...PAGE, shows: undefined }], /scenes\[1\]\.shows: is missing: name the `change`/);
		await assertProblem([{ ...LOOK, shows: { ...SHOWS, files: [] } }], /shows\.files: has 0 items/);
	});

	it('refuses a file that the pull request does not change, and one that nobody sees in use', async () => {
		await assertProblem(
			[{ ...LOOK, shows: { ...SHOWS, files: ['src/other.ts'] } }],
			/shows\.files\[0\]: "src\/other\.ts" is not a file that the pull request changes/,
		);
		await assertProblem(
			[{ ...LOOK, shows: { ...SHOWS, files: ['a.test.ts'] } }],
			/shows\.files\[0\]: a\.test\.ts is a test, which nobody sees in use/,
		);
	});

	it('takes a reason for a scene that looks the same before, but not without what it shows', async () => {
		assert.deepEqual(await problemsOf(demoOf({ ...LOOK, sameBefore: 'Only the easing differs.' })), []);
		await assertProblem([{ ...LOOK, sameBefore: '' }], /scenes\[0\]\.sameBefore: needs text/);
		await assertProblem(
			[{ kind: 'text', text: 'x', sameBefore: 'x' }, LOOK],
			/scenes\[0\]\.sameBefore: is not a known field/,
		);
	});

	it('needs one use of a page whose maker changed, and three different ones when the maker is new', async () => {
		const once = [USED[1]];

		assert.deepEqual(await problemsOf(demoOf(MAKE, { ...PAGE, steps: once, shows: SHOWS })), []);
		await assertProblem([MAKE, { ...PAGE, steps: [], shows: SHOWS }], /Use that with at least 1 different step,/);
		await assertProblem([MAKE, { ...PAGE, steps: once }], /Use that with at least 3 different steps/);
		await assertProblem(
			[MAKE, { ...PAGE, steps: [USED[0], USED[0], USED[0], { action: 'wait', value: 500 }] }],
			/at least 3 different steps/,
		);
	});
});
