// A data file that is complete and correct, for the tests that break one part of it at a time.
import { ARTIFACTS, checkData } from '../lib/pull-request/validate-data.mjs';
import { commitsOf } from './commits.mjs';

/** The two commits of the pull request. */
export const COMMITS = commitsOf({
	'head:a.ts': 'function main() {\n	return two(menu);\n',
	'head:api.py': 'def load():\n',
	'head:data/orders.json': '[]\n',
	'head:user.ts': 'const user = { email };\n',
	'base:a.ts': 'function main() {\n',
	'base:user.ts': 'const user = { mail };\n',
	'base:gone.ts': 'x\n',
});

/** The pull request that the data file describes. */
export const REQUEST = {
	repo: 'octo/app',
	number: 7,
	title: 'Open the menu',
	body: 'A visitor pressed Menu, and nothing opened. It closes #12.',
	commits: [{ title: 'Return the menu', body: 'It was not returned.' }],
	issues: [{ name: 'octo/app#12', title: 'The menu is broken', body: 'Nothing opens when I press Menu.' }],
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
	files: [
		{
			path: 'a.ts',
			status: 'modified',
			patch: '@@ -1 +1,2 @@\n function main() {\n+	return two(menu);',
		},
		{ path: 'new.ts', status: 'added' },
		{ path: 'gone.ts', status: 'removed' },
		{ path: 'a.test.ts', status: 'modified' },
	],
};

/** What the checks of one form know about it. */
export const CONTEXT = { files: REQUEST.files, getFile: COMMITS.getFile };

/** What the checks of the whole data know about it. */
export const PLACES = { applies: ARTIFACTS, ruledOut: [], pull: REQUEST, commits: COMMITS };

/** The sources that the texts of the data name. */
export const PROVED_BY = {
	menu: { file: 'a.ts', quote: 'return two(menu);' },
	report: { says: 'Nothing opens when I press Menu.', from: 'issue' },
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
	summary: 'Opens.[^menu]',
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
	synthetic: null,
	perRun: 'Starts once.',
	leavesOut: 'Nothing.',
};

/** What a benchmark is for. */
export const NOTE = 'It opens the menu.[^menu]';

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

const STEP = { title: 'Send', from: 'a', to: 'b', before: 'Sends a name.[^menu]', after: 'Sends an address.[^menu]' };
const [PART, ...OTHER_PARTS] = GRAPH.nodes;
const CHANGED = { ...PART, kind: 'changed' };
const EXPLAINED = {
	...CHANGED,
	detail: 'Sends an address.',
	why: 'Parses input.',
	files: [{ path: 'a.ts', lines: [1, 2] }],
};
const FLOW = {
	nodes: GRAPH.nodes.map((node) => ({ ...node, shape: node.id === 'a' ? 'document' : 'database' })),
	edges: [{ from: 'a', to: 'b', record: 'user' }],
};

/** One stage that data passes, which is a box of the data diagram. */
export const STAGE = { box: 'a', role: 'source', file: 'a.ts', lines: [1, 2] };

/** How records go through both commits. */
export const RECORDED = {
	inputs: ['a1', 'a2'].map((name, index) => ({
		name,
		path: `demo/${name}.json`,
		text: JSON.stringify({ id: name, total: index }),
		why: 'The menu reads it.[^menu]',
	})),
	files: [{ path: 'demo/run.mjs', text: 'x' }],
	command: 'node demo/run.mjs',
	key: 'id',
	stages: [STAGE, { ...STAGE, box: 'b', role: 'sink' }],
};

/** The architecture form, with its data. */
export const ARCHITECTURE = {
	chosen: 'asked',
	covers: COVERS,
	title: 'Move',
	summary: 'Moves.[^menu]',
	before: { ...GRAPH, nodes: [{ ...CHANGED, detail: 'Sends a name.' }, ...OTHER_PARTS] },
	after: { ...GRAPH, nodes: [EXPLAINED, ...OTHER_PARTS] },
	result: { before: 'Nothing opens.[^menu]', after: 'The menu opens.[^menu]' },
	walk: [
		{ ...STEP, dataStep: 2 },
		{ ...STEP, title: 'Answer', from: 'b', to: 'a', dataStep: null },
	],
	data: {
		summary: 'The name becomes an address.[^menu]',
		before: FLOW,
		after: FLOW,
		records: [
			{
				id: 'user',
				name: 'User',
				before: { file: 'user.ts', lines: [1, 1], fields: [{ name: 'mail', type: 'string' }] },
				after: { file: 'user.ts', lines: [1, 1], fields: [{ name: 'email', type: 'string', was: 'mail' }] },
			},
		],
		walk: [STEP, { ...STEP, title: 'Save', from: 'b', to: 'a' }],
		recorded: RECORDED,
	},
};

/** A service that a stand-in plays. */
export const SERVICE = {
	name: 'Rates',
	kind: 'third-party',
	why: 'The menu reads this form.[^menu]',
	env: { RATES_URL: '{url}' },
	answers: [
		{ call: 'GET /rates', status: 503, times: 1 },
		{ call: 'GET /rates', body: { cad: 1.4 } },
	],
};

/** Returns forms of which each says that the user asked for the artifact, unless it gives another reason. */
const askedFor = (forms) =>
	Object.fromEntries(
		Object.entries(forms).map(([name, form]) => [
			name,
			ARTIFACTS.includes(name) && Object(form) === form && !Array.isArray(form) && !form.skip
				? { chosen: 'asked', ...form }
				: form,
		]),
	);

/** Every form, filled in. */
export const GOOD = askedFor({
	madeWith: { model: 'Model 5.6 (mini)', tool: 'Codex', effort: 'high' },
	change: CHANGE,
	sources: PROVED_BY,
	terms: [
		{
			term: 'parser',
			simple: 'Something that reads text and sorts out what each part means.',
			technical: 'A program that turns text into data.[^menu]',
			example: '`main` returns the menu.[^menu]',
		},
	],
	'visual-diff': { states: [STATE] },
	'code-tour': {
		summary: 'Adds.[^menu]',
		verify: [{ covers: COVERS, title: 'Empty', detail: 'None.', stops: [1] }],
		flow: { title: 'Flow', ...GRAPH },
		stops: [STOP],
	},
	architecture: ARCHITECTURE,
	contract: {
		summary: 'One value is gone.[^menu]',
		entries: [
			{
				covers: COVERS,
				where: 'The module',
				notice: 'build',
				find: 'x',
				use: '',
				calls: { before: "import { x } from 'gone';", after: '' },
				affects: 'Code that imports it.[^menu]',
				action: 'Take the import out.[^menu]',
				ifNothing: 'The import fails.',
				outcome: { unchanged: { command: 'node use.js x' }, edited: { command: 'node use.js' } },
				what: 'Names the menu.',
				before: { name: 'x', signature: 'x', file: 'gone.ts', lines: [1, 1] },
			},
		],
	},
	performance: {
		note: 'Moves to React 19.[^menu]',
		timing: [{ name: 'Start', command: 'node cli.js --help', ...METHOD }],
	},
	network: {
		summary: 'It asks again.[^run]',
		services: [SERVICE],
		cases: [{ covers: COVERS, title: 'The service fails once', command: 'node cli.js rate' }],
	},
	'bug-fix': {
		title: 'The menu did not open',
		reported: 'A visitor pressed Menu.[^report]',
		cause: { text: 'It read one line.', file: 'a.ts', lines: [1, 1] },
		fix: { text: 'It reads two.', file: 'a.ts', lines: [1, 2] },
		guard: null,
		cases: [
			{
				covers: COVERS,
				title: 'Press Menu',
				page: { path: '/', steps: [] },
				expect: { shows: 'nav', why: 'The report asks for it.[^report]' },
			},
		],
	},
	demo: {
		title: 'Menu',
		summary: 'It opens.[^menu]',
		synthetic: 'The menu data is synthetic.',
		files: [{ path: 'demo/in.json', text: '{}' }],
		scenes: [
			{ kind: 'text', title: 'Start', text: '/menu', note: 'In your agent.' },
			{ kind: 'input', title: 'The menu', path: 'demo', open: [{ file: 'in.json', look: '{}' }] },
			{ kind: 'cli', title: 'Run', command: 'node cli.js demo/in.json', shows: SHOWS },
			{ kind: 'file', title: 'Result', file: 'out/menu.html', steps: USED, shows: SHOWS },
			{ kind: 'ui', title: 'Open it', path: '/', steps: STATE.steps, shows: SHOWS },
		],
	},
});

/**
 * Checks a data file without keeping its proofs.
 *
 * @param {any} data The parsed file.
 * @param {Parameters<typeof checkData>[1]} pullRequest The pull request.
 * @returns {Promise<string[]>} Every problem.
 */
export const validateData = async (data, pullRequest) => (await checkData(data, pullRequest)).problems;

/**
 * Returns the problems of the complete data file with some of its forms replaced. A form that says nothing of why it was made
 * counts as asked for.
 *
 * @param {Record<string, unknown>} changes The replacements.
 * @returns {Promise<string[]>} The problems.
 */
export function problemsOf(changes) {
	return validateData({ ...GOOD, ...askedFor(changes) }, PLACES);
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
