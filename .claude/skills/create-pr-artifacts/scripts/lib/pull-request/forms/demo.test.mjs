import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, INPUT, PLACES, SHOWS, STATE, USED, demoOf, problemsOf } from '../../../test-support/forms.mjs';
import { checkData } from '../validate-data.mjs';

const MAKE = { kind: 'cli', command: 'make', shows: SHOWS };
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
	it('refuses null in place of the steps on a file, and takes a file without steps', async () => {
		const { steps: _steps, ...unused } = PAGE;

		await assertProblem([{ ...PAGE, steps: null }], /scenes\[0\]\.steps: must be a list/);
		assert.doesNotMatch((await problemsOf(demoOf(unused))).join('\n'), /steps: must be a list/);
	});

	it('refuses a step that is null', async () => {
		await assertProblem([{ ...PAGE, steps: [null] }], /scenes\[0\]\.steps\[0\]/);
	});

	it('refuses a command, a page or a file that names no part of the change', async () => {
		assert.deepEqual(await problemsOf(demoOf(MAKE, PAGE)), []);
		await assertProblem(
			[{ ...MAKE, shows: undefined }, PAGE],
			/scenes\[0\]\.shows: is missing: name the `change`.*gets the demo ready in `prepare`/,
		);
		await assertProblem([{ ...LOOK, shows: undefined }], /scenes\[0\]\.shows: is missing: name the `change`/);
		await assertProblem([LOOK, { ...LOOK, shows: { files: ['a.ts'] } }], /scenes\[1\]\.shows\.change: needs text/);
		await assertProblem([MAKE, { ...PAGE, shows: undefined }], /scenes\[1\]\.shows: is missing: name the `change`/);
		await assertProblem([{ ...LOOK, shows: { ...SHOWS, files: [] } }], /shows\.files: has 0 items/);
	});

	it('compares one page or command, after any input that both commits get', async () => {
		const use = { kind: 'cli', command: 'mytool demo/guide', shows: SHOWS };
		const compare = (...scenes) => problemsOf({ demo: { ...demoOf(...scenes).demo, compare: true } });

		assert.deepEqual(await compare(INPUT, use), []);
		assert.deepEqual(await compare(INPUT, { ...INPUT, title: 'y' }, LOOK), []);
		assert.match((await compare(use, LOOK)).join(), /demo\.compare: needs exactly one scene/);
		assert.match((await compare(LOOK, INPUT)).join(), /demo\.compare: needs exactly one scene/);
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

	it('films a page of the project on another screen, and no other scene or size', async () => {
		assert.deepEqual(await problemsOf(demoOf({ ...LOOK, size: 'phone' })), []);
		assert.deepEqual(await problemsOf(demoOf({ ...LOOK, size: 'desktop' })), []);
		await assertProblem(
			[{ ...LOOK, size: 'tablet' }],
			/scenes\[0\]\.size: must be desktop or phone, or be left out/,
		);
		await assertProblem([{ ...MAKE, size: 'phone' }], /scenes\[0\]\.size: is not a known field/);
	});

	it('takes a reason for a scene that looks the same before, but not without what it shows', async () => {
		assert.deepEqual(await problemsOf(demoOf({ ...LOOK, sameBefore: 'Only the easing differs.' })), []);
		await assertProblem([{ ...LOOK, sameBefore: '' }], /scenes\[0\]\.sameBefore: needs text/);
		await assertProblem(
			[{ kind: 'text', text: 'x', sameBefore: 'x' }, LOOK],
			/scenes\[0\]\.sameBefore: is not a known field/,
		);
	});

	it('has to say in the video which data is synthetic, and keeps each line of it short', async () => {
		const problemsWith = (more, scene = LOOK) =>
			problemsOf({ demo: { ...demoOf(scene).demo, files: [], synthetic: undefined, ...more } });
		const stored = { ...LOOK, steps: [{ action: 'store', value: 'seen=1' }, ...STATE.steps] };

		assert.deepEqual(await problemsWith({}), []);

		for (const [more, scene] of [
			[{ files: [{ path: 'demo/in.json', text: '{}' }] }],
			[{ env: { MODE: 'test' } }],
			[{}, stored],
		]) {
			const problems = await problemsWith(more, scene);

			assert.equal(problems.length, 1, problems.join('\n'));
			assert.match(problems[0], /^demo\.synthetic: is missing: say which data in the video is synthetic/);
			assert.deepEqual(await problemsWith({ ...more, synthetic: 'The menu is synthetic.' }, scene), []);
		}

		assert.match(
			(await problemsWith({ synthetic: 'x'.repeat(81) })).join(),
			/synthetic: is 81 characters, .* is 80/,
		);
		await assertProblem([{ ...LOOK, shows: { ...SHOWS, change: 'x'.repeat(111) } }], /the limit is 110/);
	});

	it('compares what it says is synthetic with the stored data and the scene', async () => {
		const stored = { ...LOOK, steps: [{ action: 'store', value: 'cart=7' }, ...STATE.steps] };
		const { proofs, problems } = await checkData(
			{
				...GOOD,
				scene: { about: 'One menu.', synthetic: true, set: 'window.menu.open()', ready: 'window.menu' },
				demo: { ...GOOD.demo, ...demoOf(stored).demo },
			},
			PLACES,
		);
		const { evidence } = proofs.entries.find(({ path }) => path === 'demo.synthetic') ?? {};

		assert.deepEqual(problems, []);
		assert.match(evidence.map(({ text }) => text).join('\n'), /cart=7[\s\S]*window\.menu\.open\(\)/);
	});

	it('takes up to three commands that run off camera, and a server only for a page', async () => {
		const problemsWith = (more, scene = LOOK) => problemsOf({ demo: { ...demoOf(scene).demo, ...more } });
		const prepare = ['npm run build', 'node demo/seed.mjs', 'npm run seed'];

		assert.deepEqual(await problemsWith({ prepare, start: 'npm run host -- {port}' }), []);
		assert.match(
			(await problemsWith({ prepare: [...prepare, 'make'] })).join(),
			/prepare: has 4 items, and 0 to 3/,
		);
		assert.match((await problemsWith({ prepare: ['vercel deploy'] })).join(), /prepare\[0\]: may only install/);
		assert.match((await problemsWith({ start: 'rm -rf x' })).join(), /demo\.start: may only install/);
		assert.match(
			(await problemsWith({ start: 'npm start' }, MAKE)).join(),
			/start: serves the page of a `ui` scene/,
		);
		assert.match((await problemsWith({ env: { 'A B': '1' } })).join(), /demo\.env: must name each variable/);
	});

	it('needs one use of a page whose maker changed, and three different ones when the maker is new', async () => {
		const once = [USED[1]];

		assert.deepEqual(await problemsOf(demoOf(MAKE, { ...PAGE, steps: once, shows: SHOWS })), []);
		await assertProblem([MAKE, { ...PAGE, steps: [], shows: SHOWS }], /Use that with at least 1 different step,/);
		await assertProblem(
			[MAKE, { ...PAGE, shows: SHOWS }, { ...PAGE, file: 'b.html', steps: [], shows: SHOWS }],
			/^demo\.scenes\[2\]\.steps: point at no part of the page/,
		);
		await assertProblem([MAKE, { ...PAGE, steps: once }], /Use that with at least 3 different steps/);
		await assertProblem(
			[MAKE, { ...PAGE, steps: [USED[0], USED[0], USED[0], { action: 'wait', value: 500 }] }],
			/at least 3 different steps/,
		);
	});
});
