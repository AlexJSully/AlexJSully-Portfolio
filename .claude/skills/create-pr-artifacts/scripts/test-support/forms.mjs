// A data file that is complete and correct, for the tests that break one part of it at a time.
import { ARTIFACTS, validateData } from '../lib/pull-request/validate-data.mjs';

/** The pull request that the data file describes. */
export const CONTEXT = {
	applies: [],
	files: [
		{ path: 'a.ts', status: 'modified' },
		{ path: 'new.ts', status: 'added' },
		{ path: 'gone.ts', status: 'removed' },
		{ path: 'a.test.ts', status: 'modified' },
	],
	getFile: async (side, path) =>
		({ 'head:a.ts': 'one\ntwo\n', 'head:api.py': 'def load():\n', 'base:a.ts': 'one\n', 'base:gone.ts': 'x\n' })[
			`${side}:${path}`
		] ?? null,
};

/** What the pull request changes. */
export const CHANGE = {
	about: ['interface'],
	purpose: 'The menu did not open.',
	usedBy: 'A visitor of the site.',
	behaviours: [
		{
			id: 'menu',
			situation: 'A visitor presses Menu.',
			before: 'Nothing happens.',
			after: 'The menu opens.',
			files: ['a.ts', 'new.ts'],
		},
	],
	example: 'A menu with two dishes.',
	publicChanges: ['x'],
	calls: ['Rates'],
	data: ['orders'],
	fixes: 'The menu did not open.',
};

/** The behaviours that an artifact shows. */
const COVERS = ['menu'];

/** One state of a page. */
export const STATE = {
	covers: COVERS,
	title: 'Menu',
	summary: 'Opens.',
	path: '/',
	steps: [{ action: 'click', selector: '#menu' }],
};

/** A diagram of two parts, of which the first is new. */
export const GRAPH = {
	nodes: [
		{ id: 'a', label: 'A', shape: 'function', kind: 'new' },
		{ id: 'b', label: 'B', shape: 'database', kind: 'context' },
	],
	edges: [{ from: 'a', to: 'b' }],
};

/** One stop of a code tour. */
export const STOP = { title: 'Parser', file: 'a.ts', lines: [1, 2], note: 'Reads.' };

/** How a command was measured, and what it shows. */
export const METHOD = {
	covers: COVERS,
	calls: 'The `main` function.',
	input: 'No data.',
	perRun: 'Starts once.',
	leavesOut: 'Nothing.',
};

/** Which part of the change a scene shows. */
export const SHOWS = { covers: COVERS, change: 'The menu opens.', files: ['a.ts'] };

/** Steps that use a page. */
export const USED = [
	{ action: 'drag', selector: 'input', value: '50% > 90%' },
	{ action: 'click', selector: 'button' },
	{ action: 'scrollTo', selector: 'footer' },
];

/** A scene that shows a folder of input. */
export const INPUT = {
	kind: 'input',
	title: 'A guide with a draft',
	path: 'demo/guide',
	open: [{ file: 'a.json', look: '"draft"' }],
};

const STEP = { title: 'Send', from: 'a', to: 'b', before: 'Sends a name.', after: 'Sends an address.' };
const EXPLAINED = [
	{ ...GRAPH.nodes[0], why: 'Parses input.', files: [{ path: 'a.ts', lines: [1, 2] }] },
	GRAPH.nodes[1],
];
const SAMPLES = { a: ['name: sam'], b: ['saved: yes'] };
const FLOW = {
	nodes: GRAPH.nodes.map((node) => ({ ...node, sample: SAMPLES[node.id] })),
	edges: [{ from: 'a', to: 'b', record: 'user' }],
};

/** One stage that data passes, which is a box of the data diagram. */
export const STAGE = { box: 'a', role: 'source', file: 'a.ts', lines: [1, 2] };

/** How records go through both commits. */
export const RECORDED = {
	input: 'Made-up orders.',
	files: [{ path: 'demo/run.mjs', text: 'x' }],
	command: 'node demo/run.mjs',
	key: 'id',
	stages: [STAGE, { ...STAGE, box: 'b', role: 'sink' }],
};

/** The architecture form, with its data. */
export const ARCHITECTURE = {
	covers: COVERS,
	title: 'Move',
	summary: 'Moves.',
	before: { ...GRAPH, points: [] },
	after: { ...GRAPH, nodes: EXPLAINED, points: ['Less.'] },
	walk: [
		{ ...STEP, dataStep: 2 },
		{ ...STEP, title: 'Answer', from: 'b', to: 'a', dataStep: null },
	],
	terms: [{ term: 'Parser', meaning: 'Turns text into data.' }],
	data: {
		summary: 'The name becomes an address.',
		before: FLOW,
		after: FLOW,
		records: [
			{
				id: 'user',
				name: 'User',
				before: { fields: [{ name: 'mail', type: 'string', example: 'sam' }] },
				after: { fields: [{ name: 'email', type: 'string', was: 'mail' }] },
			},
		],
		walk: [STEP, { ...STEP, title: 'Save' }],
		recorded: RECORDED,
	},
};

/** A service that a stand-in plays. */
export const SERVICE = {
	name: 'Rates',
	kind: 'third-party',
	env: { RATES_URL: '{url}' },
	answers: [
		{ call: 'GET /rates', status: 503, times: 1 },
		{ call: 'GET /rates', body: { cad: 1.4 } },
	],
};

/** Every form, filled in. */
export const GOOD = {
	madeWith: { model: 'Model 5.6 (mini)', tool: 'Codex', effort: 'high' },
	change: CHANGE,
	'visual-diff': { states: [STATE] },
	'code-tour': {
		summary: 'Adds.',
		verify: [{ covers: COVERS, title: 'Empty', detail: 'None.', stops: [1] }],
		flow: { title: 'Flow', ...GRAPH },
		stops: [STOP],
	},
	architecture: ARCHITECTURE,
	contract: {
		summary: 'One value is gone.',
		entries: [
			{
				covers: COVERS,
				where: 'The module',
				notice: 'build',
				find: 'x',
				use: '',
				action: 'Leave out `x`',
				calls: { before: "import { x } from 'gone';", after: '' },
				ifNothing: 'The import fails.',
				what: 'Names the menu.',
				before: { name: 'x', signature: 'x', file: 'gone.ts', lines: [1, 1] },
			},
		],
	},
	performance: { note: 'Moves to React 19.', timing: [{ name: 'Start', command: 'node cli.js --help', ...METHOD }] },
	network: {
		summary: 'It asks again.',
		services: [SERVICE],
		cases: [{ covers: COVERS, title: 'The service fails once', command: 'node cli.js rate' }],
	},
	'bug-fix': {
		title: 'The menu did not open',
		reported: 'A visitor pressed Menu.',
		cause: { text: 'It read one line.', file: 'a.ts', lines: [1, 1] },
		fix: { text: 'It reads two.', file: 'a.ts', lines: [1, 2] },
		guard: null,
		cases: [{ covers: COVERS, title: 'Press Menu', page: { path: '/', steps: [] }, expect: { shows: 'nav' } }],
	},
	demo: {
		title: 'Menu',
		summary: 'It opens.',
		madeUp: 'The menu data is made up.',
		files: [{ path: 'demo/in.json', text: '{}' }],
		scenes: [
			{ kind: 'text', title: 'Start', text: '/menu', note: 'In your agent.' },
			{ kind: 'input', title: 'The menu', path: 'demo', open: [{ file: 'in.json', look: '{}' }] },
			{ kind: 'cli', title: 'Run', command: 'node cli.js demo/in.json', shows: SHOWS },
			{ kind: 'file', title: 'Result', file: 'out/menu.html', steps: USED, shows: SHOWS },
			{ kind: 'ui', title: 'Open it', path: '/', steps: STATE.steps, shows: SHOWS },
		],
	},
};

/**
 * Returns the problems of the complete data file with some of its forms replaced.
 *
 * @param {Record<string, unknown>} changes The replacements.
 * @returns {Promise<string[]>} The problems.
 */
export function problemsOf(changes) {
	return validateData({ ...GOOD, ...changes }, { ...CONTEXT, applies: ARTIFACTS, ruledOut: [] });
}

/**
 * Returns the complete demo with other scenes, and a reason to show no input when a command comes before any.
 *
 * @param {...object} scenes The scenes, of which a title may be left out.
 * @returns {{ demo: object }} The form.
 */
export function demoOf(...scenes) {
	const [first] = scenes.filter(({ kind }) => kind !== 'text');
	const noInput = first?.kind === 'cli' ? { noInput: 'It reads no data.' } : {};

	return { demo: { ...GOOD.demo, ...noInput, scenes: scenes.map((scene) => ({ title: 'x', ...scene })) } };
}
