import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CONTEXT } from '../../../test-support/forms.mjs';
import { Checker, checkAddedFiles, checkCommand, checkPage, checkPlace, isInside, listOf } from './checker.mjs';
import { numbersInCode } from './claims.mjs';

/** Returns the problems that some checks find. */
async function problemsFrom(work) {
	const check = new Checker();

	await work(check);

	return check.problems;
}

describe('Checker', () => {
	it('names the value and its limit for a text that is missing or too long', async () => {
		const problems = await problemsFrom((check) => {
			assert.deepEqual(
				[check.text('four', 'a', 4), check.text(' ', 'b', 4), check.text('fives', 'c', 4)],
				[true, false, false],
			);
		});

		assert.deepEqual(problems, ['b: needs text', 'c: is 5 characters, and the limit is 4']);
	});

	it('takes a figure in the words of a page only when the changed code sets it', async () => {
		const check = new Checker(numbersInCode([{ path: 'a.ts', patch: '+wait(150);' }]));

		assert.deepEqual(
			['Waits 150 ms.', 'Waits 90 ms.', 'Is 3 times faster.', ''].map((text) => check.prose(text, 'a', 40)),
			[true, false, false, false],
		);
		assert.deepEqual(
			check.problems.map((problem) => problem.replace(/;.*/, '')),
			[
				'a: says "90 ms", which the changed code does not hold',
				'a: says "3 times faster", and only a script may compare figures',
				'a: needs text',
			],
		);
	});

	it('returns something to go on with for what is no list, or holds nothing', async () => {
		const problems = await problemsFrom((check) => {
			assert.deepEqual(check.list('x', 'a', 0, 2), []);
			assert.deepEqual(check.list([null], 'b', 0, 2), [{}]);
			check.list([1, 2, 3], 'c', 0, 2);
		});

		assert.deepEqual(problems, ['a: must be a list', 'c: has 3 items, and 0 to 2 are allowed']);
	});

	it('names a field that a form does not have', async () => {
		assert.deepEqual(await problemsFrom((check) => check.keys({ titel: 'x' }, 'a', ['title', 'note'])), [
			'a.titel: is not a known field; the fields are title, note',
		]);
	});
});

describe('listOf', () => {
	it('returns a list as it is, and an empty one for what is no list', () => {
		assert.deepEqual([[1, null], undefined, null, 'ab', { length: 2 }].map(listOf), [[1, null], [], [], [], []]);
	});
});

describe('isInside', () => {
	it('takes only a path that stays in the repository, on any system', () => {
		for (const path of ['src/a.ts', '.github/a.yml', 'a..b/c', 'src/a:b']) {
			assert.equal(isInside(path), true, path);
		}

		for (const path of ['/etc/x', '~/x', String.raw`C:\x`, String.raw`\\host\x`, '../x', 'a/../../x', 'a/..', 7]) {
			assert.equal(isInside(path), false, String(path));
		}
	});
});

describe('checkPage', () => {
	const problemsOfPage = (page) =>
		problemsFrom((check) => checkPage(check, { path: '/', steps: [], ...page }, 'page', { fields: ['on'] }));
	const problemsOfStep = (step) => problemsOfPage({ steps: [step] });

	it('takes the longest wait, a value to store, and a key without a selector', async () => {
		const steps = [
			{ action: 'wait', value: 5000 },
			{ action: 'store', value: 'seen=' },
			{ action: 'press', value: 'Tab' },
			{ action: 'click', selector: '#menu', on: 'mobile' },
			{ action: 'click', selector: 'a svg' },
		];

		assert.deepEqual(await problemsOfPage({ steps, colorScheme: 'dark' }), []);
	});

	it('refuses another server, an unknown colour scheme, and too many steps', async () => {
		const steps = Array.from({ length: 13 }, () => ({ action: 'click', selector: 'a' }));

		assert.deepEqual(await problemsOfPage({ path: '//other.example', steps, colorScheme: 'blue' }), [
			'page.path: must start with a single /, for example /contact',
			'page.colorScheme: must be light or dark',
			'page.steps: has 13 items, and 0 to 12 are allowed',
		]);
	});

	for (const [what, step, expected] of [
		['no wait at all', { action: 'wait', value: 0 }, 'value: must be 1 to 5000 milliseconds'],
		['a wait that is too long', { action: 'wait', value: 5001 }, 'value: must be 1 to 5000 milliseconds'],
		['a stored value without a key', { action: 'store', value: '=1' }, 'value: must be key=value'],
		['a click on nothing', { action: 'click' }, 'selector: needs text'],
		['an empty field', { action: 'fill', selector: '#name' }, 'value: needs text'],
		[
			'a selector that typing ignores',
			{ action: 'type', selector: '#name', value: 'x' },
			'selector: is not used by type, which types where the cursor is; click or focus the element first',
		],
		['another size', { action: 'click', selector: 'a', on: 'watch' }, 'on: must be mobile or desktop'],
	]) {
		it(`refuses a step with ${what}`, async () => {
			assert.deepEqual(await problemsOfStep(step), [`page.steps[0].${expected}`]);
		});
	}

	it('names the actions when a step has none of them', async () => {
		assert.match(
			(await problemsOfStep({ action: 'tap' })).join(),
			/steps\[0\]\.action: must be one of click, hover/,
		);
	});
});

describe('checkCommand', () => {
	it('refuses a command that deletes or that acts outside this computer', async () => {
		for (const command of ['rm -rf dist', 'vercel deploy']) {
			assert.deepEqual(await problemsFrom((check) => checkCommand(check, command, 'x')), [
				'x: may only install, build, serve or run the project on this computer',
			]);
		}

		assert.deepEqual(await problemsFrom((check) => checkCommand(check, 'npm run build', 'x')), []);
	});

	it('refuses a command that changes Git or GitHub or opens a window, and says which', async () => {
		for (const [command, what] of [
			['git push', 'changes a Git repository'],
			['gh pr edit 7 --title x', 'changes GitHub'],
			['npx playwright test --headed', 'opens a window, signs in, or controls other programs'],
			['sudo make', 'runs as the administrator'],
		]) {
			assert.match((await problemsFrom((check) => checkCommand(check, command, 'x'))).join(), new RegExp(what));
		}
	});
});

describe('checkAddedFiles', () => {
	it('refuses code that opens a browser window, and takes the same words in a file that is only read', async () => {
		const text = 'await chromium.launch({ headless: false });';
		const problems = (path) => problemsFrom((check) => checkAddedFiles(check, [{ path, text }], 'files', 1));

		assert.match((await problems('demo.mjs')).join(), /files\[0\]\.text: is code that opens a window/);
		assert.deepEqual(await problems('notes.txt'), []);
	});

	it('refuses a file outside the repository, and one that is too long', async () => {
		const files = [
			{ path: '../x.js', text: 'x' },
			{ path: 'a.js', text: 'x'.repeat(6001) },
		];

		assert.deepEqual(await problemsFrom((check) => checkAddedFiles(check, files, 'files', 2)), [
			'files[0].path: must be inside the repository',
			'files[1].text: is 6001 characters, and the limit is 6000',
		]);
	});
});

describe('checkPlace', () => {
	const AT = { file: 'file', lines: 'lines', removed: 'use base' };
	const problemsOfPlace = (place, at = {}) =>
		problemsFrom((check) => checkPlace(check, { side: 'head', ...place }, { ...AT, ...at }, CONTEXT));

	it('takes lines up to the last one, and a whole file without any', async () => {
		assert.deepEqual(await problemsOfPlace({ file: 'a.ts', lines: [2, 2] }), []);
		assert.deepEqual(await problemsOfPlace({ file: 'a.ts' }, { wholeFile: true }), []);
	});

	it('refuses lines that are no range of the file', async () => {
		for (const lines of [undefined, [1], [0, 1], [2, 1], [1, 2, 3], [1.5, 2], ['1', '2']]) {
			assert.deepEqual(await problemsOfPlace({ file: 'a.ts', lines }), ['lines: must be [first, last]']);
		}

		assert.deepEqual(await problemsOfPlace({ file: 'a.ts', lines: [1, 3] }), [
			'lines: ends at 3, but a.ts has 2 lines',
		]);
	});

	it('says what to do for a file that head removes, and reads nothing outside the repository', async () => {
		assert.deepEqual(await problemsOfPlace({ file: 'gone.ts', lines: [1, 1] }), [
			'file: gone.ts is not in the head commit; use base',
		]);
		assert.deepEqual(await problemsOfPlace({ file: 'other.ts', lines: [1, 1] }), [
			'file: other.ts is not in the head commit',
		]);
		assert.deepEqual(await problemsOfPlace({ file: '/etc/hosts', lines: [1, 1] }), [
			'file: must be a path inside the repository',
		]);
	});
});
