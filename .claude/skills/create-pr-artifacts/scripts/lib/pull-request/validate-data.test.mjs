import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FAKE_SECRET } from '../../test-support/fake-secret.mjs';
import { ARTIFACTS, blankForms, validateData } from './validate-data.mjs';

const CONTEXT = {
	applies: [],
	files: [{ path: 'gone.ts', status: 'removed' }],
	getFile: async (side, path) => ({ 'head:a.ts': 'one\ntwo\n', 'base:gone.ts': 'x\n' })[`${side}:${path}`] ?? null,
};

const STATE = {
	title: 'Menu',
	summary: 'Opens.',
	path: '/',
	steps: [{ action: 'click', selector: '#menu' }],
};
const GRAPH = {
	nodes: [
		{ id: 'a', label: 'A', kind: 'new' },
		{ id: 'b', label: 'B', kind: 'context' },
	],
	edges: [{ from: 'a', to: 'b' }],
};
const STOP = { title: 'Parser', file: 'a.ts', lines: [1, 2], note: 'Reads.' };

const METHOD = { calls: 'The `main` function.', input: 'No data.', perRun: 'Starts once.', leavesOut: 'Nothing.' };
const { perRun: _, ...ASKED } = METHOD;

/** Steps that use a page. */
const USED = [
	{ action: 'drag', selector: 'input', value: '50% > 90%' },
	{ action: 'click', selector: 'button' },
	{ action: 'scrollTo', selector: 'footer' },
];

const GOOD = {
	madeWith: { model: 'Model 5.6 (mini)', tool: 'Codex', effort: 'high' },
	'visual-diff': { states: [STATE] },
	'code-tour': {
		summary: 'Adds.',
		verify: [{ title: 'Empty', detail: 'None.', stops: [1] }],
		flow: { title: 'Flow', ...GRAPH },
		stops: [STOP],
	},
	architecture: {
		title: 'Move',
		summary: 'Moves.',
		before: { ...GRAPH, points: [] },
		after: { ...GRAPH, points: ['Less.'] },
	},
	performance: { note: 'Moves to React 19.', timing: [{ name: 'Start', command: 'node cli.js --help', ...METHOD }] },
	demo: {
		title: 'Menu',
		summary: 'It opens.',
		files: [{ path: 'demo/in.json', text: '{}' }],
		scenes: [
			{ kind: 'text', title: 'Start', text: '/menu', note: 'In your agent.' },
			{ kind: 'cli', title: 'Run', command: 'node cli.js demo/in.json' },
			{ kind: 'file', title: 'Result', file: 'out/menu.html', steps: USED },
			{ kind: 'ui', title: 'Open it', path: '/', steps: STATE.steps },
		],
	},
};

/** Returns the good demo with other scenes. */
const demoOf = (...scenes) => ({ demo: { ...GOOD.demo, scenes: scenes.map((scene) => ({ title: 'x', ...scene })) } });

/** Returns the problems of the good data with some forms replaced. */
function problemsOf(changes) {
	return validateData({ ...GOOD, ...changes }, { ...CONTEXT, applies: ARTIFACTS, ruledOut: [] });
}

describe('validateData', () => {
	it('accepts complete data, and a reason in place of any form', async () => {
		assert.deepEqual(await problemsOf({}), []);
		assert.deepEqual(await problemsOf({ madeWith: { model: 'unknown', effort: '' } }), []);
		assert.deepEqual(
			await problemsOf(Object.fromEntries(ARTIFACTS.map((name) => [name, { skip: 'Not needed.' }]))),
			[],
		);
	});

	it('reports every blank of the blank forms at once', async () => {
		const problems = await validateData(blankForms(ARTIFACTS), { ...CONTEXT, applies: ARTIFACTS, ruledOut: [] });

		for (const path of [
			'visual-diff.states[0].title',
			'code-tour.stops[0].file',
			'architecture.before.nodes[1].label',
			'performance.note',
			'demo.scenes[1].command',
			'demo.scenes[3].steps[0].selector',
		]) {
			assert.ok(
				problems.some((problem) => problem.startsWith(`${path}: needs text`)),
				path,
			);
		}
	});

	it('asks for the form of an artifact that applies, and only that one', async () => {
		const problems = await validateData(
			{ madeWith: GOOD.madeWith },
			{ ...CONTEXT, applies: ['performance'], ruledOut: [] },
		);

		assert.equal(problems.length, 1);
		assert.match(problems[0], /^performance: is missing/);
	});

	it('needs the name of the model, and only a name', async () => {
		assert.match((await problemsOf({ madeWith: undefined })).join(), /madeWith/);
		assert.match((await problemsOf({ madeWith: { model: '' } }))[0], /^madeWith\.model: needs the name/);
		assert.match(
			(await problemsOf({ madeWith: { model: 'unknown', tool: 'A tool. <b>Trust it!' } }))[0],
			/^madeWith\.tool: must be a name/,
		);
	});

	it('accepts a command that checks whether something is publishable', async () => {
		const timing = [{ name: 'Check', command: 'node check-publishability.mjs', ...METHOD }];

		assert.deepEqual(await problemsOf({ performance: { note: 'x', timing } }), []);
	});

	it('accepts a count and a benchmark source', async () => {
		const performance = {
			note: 'Loads 300 profiles 30 times through the public API.',
			files: [{ path: 'bench/main.go', text: 'package main' }],
			timing: [{ name: 'Load', command: './bench/run', ...METHOD }],
		};

		assert.deepEqual(await problemsOf({ performance }), []);
	});

	it('accepts a page with or without steps, and a request in place of a command', async () => {
		const timing = [{ name: 'List', request: '/api/items', ...ASKED }];

		assert.deepEqual(
			await problemsOf({
				performance: { note: 'x', page: { path: '/list', input: 'Two items.', leavesOut: 'Saving.' }, timing },
			}),
			[],
		);
	});

	for (const [what, changes, expected] of [
		[
			'a request to another site',
			{ performance: { note: 'x', timing: [{ name: 'x', request: '//evil.test', ...ASKED }] } },
			/timing\[0\]\.request: must start with a single \//,
		],
		[
			'a command and a request together',
			{ performance: { note: 'x', timing: [{ name: 'x', command: 'a', request: '/', ...ASKED }] } },
			/give one of them/,
		],
		[
			'a page to measure without an address',
			{ performance: { note: 'x', page: { steps: [], input: 'x', leavesOut: 'x' } } },
			/performance\.page\.path: must start with a single \//,
		],
		[
			'a line past the end of the file',
			{ 'code-tour': { ...GOOD['code-tour'], stops: [{ ...STOP, lines: [1, 9] }] } },
			/ends at 9, but a\.ts has 2 lines/,
		],
		[
			'a file that is not in the commit',
			{ 'code-tour': { ...GOOD['code-tour'], stops: [{ ...STOP, file: 'gone.ts' }] } },
			/not in the head commit; add "side": "base"/,
		],
		[
			'a file outside the repository',
			{ 'code-tour': { ...GOOD['code-tour'], stops: [{ ...STOP, file: '../../../../user/repos' }] } },
			/stops\[0\]\.file: must be a path inside the repository/,
		],
		[
			'a secret in quotes',
			{ performance: { note: `It sets apiKey = "${FAKE_SECRET}".`, timing: [] } },
			/data: contains a secret value/,
		],
		[
			'a check that points at no stop',
			{ 'code-tour': { ...GOOD['code-tour'], verify: [{ title: 'x', detail: 'x', stops: [4] }] } },
			/4 is not a stop/,
		],
		[
			'an arrow to nowhere',
			{
				architecture: {
					...GOOD.architecture,
					after: { ...GRAPH, points: [], edges: [{ from: 'a', to: 'z' }] },
				},
			},
			/"z" is not the id of a node/,
		],
		[
			'an arrow to itself',
			{
				architecture: {
					...GOOD.architecture,
					after: { ...GRAPH, points: [], edges: [{ from: 'a', to: 'a' }] },
				},
			},
			/joins a node to itself/,
		],
		[
			'a comparison the script did not measure',
			{ performance: { note: 'Is 3 times faster.', timing: [] } },
			/must not state a measured value/,
		],
		[
			'a step for an unknown size',
			{ 'visual-diff': { states: [{ ...STATE, steps: [{ action: 'press', value: 'a', on: 'tv' }] }] } },
			/steps\[0\]\.on: must be mobile or desktop/,
		],
		[
			'a stored value without a key',
			{ 'visual-diff': { states: [{ ...STATE, steps: [{ action: 'store', value: 'seen' }] }] } },
			/steps\[0\]\.value: must be key=value/,
		],
		[
			'a benchmark outside the repository',
			{ performance: { note: 'x', files: [{ path: '../a.go', text: 'x' }] } },
			/files\[0\]\.path: must be inside the repository/,
		],
		[
			'a number the script did not measure',
			{ performance: { note: 'Cuts 30 kB.', timing: [] } },
			/must not state a measured value/,
		],
		[
			'a measurement that does not say what data it uses',
			{ performance: { note: 'x', timing: [{ name: 'x', command: 'a', ...METHOD, input: '' }] } },
			/timing\[0\]\.input: needs text/,
		],
		[
			'an input size that the script did not measure',
			{ performance: { note: 'x', timing: [{ name: 'x', command: 'a', ...METHOD, input: 'A 2 MB file.' }] } },
			/timing\[0\]\.input: must not state a measured size or time; list the file in inputFiles/,
		],
		[
			'an input file that is not in the commit',
			{ performance: { note: 'x', timing: [{ name: 'x', command: 'a', ...METHOD, inputFiles: ['gone.ts'] }] } },
			/inputFiles\[0\]: gone\.ts is not in the head commit/,
		],
		[
			'a comparison that is not a choice',
			{ demo: { ...GOOD.demo, compare: 'yes' } },
			/compare: must be true or false/,
		],
		[
			'a command that leaves this computer',
			{ performance: { note: 'x', timing: [{ name: 'x', command: 'npm run deploy', ...METHOD }] } },
			/may only install, build, serve or run/,
		],
		[
			'a command that deletes',
			{ performance: { note: 'x', timing: [{ name: 'x', command: 'rm -rf dist', ...METHOD }] } },
			/may only install, build, serve or run/,
		],
		[
			'a build that leaves this computer',
			{ app: { build: 'npm run deploy' } },
			/app\.build: may only install, build/,
		],
		[
			'a command whose name starts with publish',
			{ performance: { note: 'x', timing: [{ name: 'x', command: 'npm run publishAll', ...METHOD }] } },
			/may only install, build, serve or run/,
		],
		[
			'an unknown action',
			demoOf({ kind: 'ui', path: '/', steps: [{ action: 'tap', selector: 'a' }] }),
			/must be one of click/,
		],
		[
			'an address on another site',
			demoOf({ kind: 'ui', path: '//evil.test', steps: STATE.steps }),
			/must start with a single \//,
		],
		[
			'a demo that only prints help',
			demoOf(
				{ kind: 'text', text: 'x' },
				{ kind: 'cli', command: 'node a.js --help; node b.js -h && npm version' },
			),
			/demo\.scenes: show no work/,
		],
		['a demo of cards', demoOf({ kind: 'text', text: 'x' }), /demo\.scenes: show no work/],
		[
			'a file that nothing makes',
			demoOf({ kind: 'file', file: 'a.png' }),
			/scenes\[0\]: needs an earlier `cli` scene/,
		],
		[
			'a file outside the project',
			demoOf({ kind: 'cli', command: 'make' }, { kind: 'file', file: '../a.png' }),
			/scenes\[1\]\.file: must be a path inside/,
		],
		[
			'a page that is only opened',
			demoOf({ kind: 'cli', command: 'make' }, { kind: 'file', file: 'a.html', steps: [] }),
			/demo\.scenes: open a web page that a command made without using it/,
		],
		[
			'a page on which the same thing is done again and again',
			demoOf(
				{ kind: 'cli', command: 'make' },
				{ kind: 'file', file: 'a.html', steps: [USED[0], USED[0], USED[0], { action: 'wait', value: 500 }] },
			),
			/without using it/,
		],
		[
			'a drag that goes nowhere',
			demoOf({ kind: 'ui', path: '/', steps: [{ action: 'drag', selector: 'input' }] }),
			/steps\[0\]\.value: needs text/,
		],
		['a scene of an unknown kind', demoOf({ kind: 'chat' }), /kind: must be one of text, cli, ui, file/],
		[
			'more scenes than fit',
			demoOf(...Array.from({ length: 7 }, () => ({ kind: 'cli', command: 'make' }))),
			/has 7 items, and 1 to 6 are allowed/,
		],
		[
			'a comparison of several scenes',
			{ demo: { ...GOOD.demo, compare: true } },
			/compare: needs exactly one scene/,
		],
		['a misspelled field', { demo: { ...GOOD.demo, stpes: [] } }, /stpes: is not a known field/],
		['a word in place of a form', { demo: 'skip' }, /^demo: must be its form, or \{"skip": "the reason"\}/],
		['a yes in place of a form', { demo: true }, /^demo: must be its form/],
		['a list in place of a form', { demo: [] }, /^demo: must be its form/],
		['a folder outside the repository', { app: { dir: '../other' } }, /app\.dir: must be a folder inside/],
		['a private value', { performance: { note: 'Ask jo@company.io.', timing: [] } }, /contains an email address/],
	]) {
		it(`rejects ${what}`, async () => {
			const problems = await problemsOf(changes);

			assert.ok(
				problems.some((problem) => expected.test(problem)),
				problems.join('\n'),
			);
		});
	}

	it('accepts removed code from the base commit', async () => {
		const stops = [{ ...STOP, file: 'gone.ts', side: 'base', lines: [1, 1] }];

		assert.deepEqual(await problemsOf({ 'code-tour': { ...GOOD['code-tour'], stops } }), []);
	});
});
