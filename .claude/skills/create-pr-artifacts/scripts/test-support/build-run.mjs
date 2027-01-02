// A run whose data makes three artifacts, two of them from the code alone, for the tests of what builds and audits it.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { questionsOf } from '../lib/audit/audit.mjs';
import { auditFiles, auditId } from '../lib/audit/questions.mjs';
import { audit } from '../lib/commands/audit.mjs';
import { build } from '../lib/commands/build.mjs';
import { createRun } from '../lib/core/run-state.mjs';
import { commitDir, openCommits } from '../lib/project/commits.mjs';
import { canConfine } from '../lib/project/confine.mjs';
import { CHANGE, METHOD } from './forms.mjs';

/** A diagram of two parts, of which the first is changed. */
export const GRAPH = {
	nodes: [
		{
			id: 'a',
			label: 'A',
			detail: 'Reads a line.',
			shape: 'function',
			kind: 'changed',
			why: 'Reads input.',
			files: [{ path: 'a.ts' }],
		},
		{ id: 'b', label: 'B', shape: 'module', kind: 'context' },
	],
	edges: [{ from: 'a', to: 'b' }],
};

/** The same diagram before the change, when nothing read the input. */
const BEFORE = {
	...GRAPH,
	nodes: [{ id: 'a', label: 'A', detail: 'Reads nothing.', shape: 'function', kind: 'changed' }, GRAPH.nodes[1]],
};

/** One step of a walk through the diagram. */
export const WALKED = {
	title: 'Read',
	from: 'a',
	to: 'b',
	before: 'Nothing.[^parser]',
	after: 'Reads a line.[^parser]',
};

/** What the pull request changes: two behaviours, of which the second is shown nowhere. */
const BEHAVIOURS = [
	{ ...CHANGE.behaviours[0], files: ['a.ts'] },
	{ ...CHANGE.behaviours[0], id: 'close', files: ['a.ts'] },
];

/** The filled-in data. */
export const DATA = {
	madeWith: { model: 'Model 1', effort: 'low' },
	change: { ...CHANGE, behaviours: BEHAVIOURS },
	sources: { parser: { file: 'a.ts', quote: 'const parsed = two(line);' } },
	'code-tour': {
		chosen: 'asked',
		summary: 'Adds a parser.[^parser]',
		verify: [{ covers: ['menu'], title: 'Empty', detail: 'None.', stops: [1] }],
		flow: null,
		stops: [{ title: 'Parser', file: 'a.ts', lines: [1, 2], note: 'Reads.' }],
	},
	architecture: {
		chosen: 'asked',
		covers: ['menu'],
		title: 'Parser',
		summary: 'New part.[^parser]',
		before: BEFORE,
		after: GRAPH,
		walk: [WALKED, WALKED],
		data: { skip: 'It stores no data.[^parser]' },
	},
	performance: {
		chosen: 'asked',
		note: 'Adds a parser.[^parser]',
		timing: [{ name: 'Start', command: 'node a.js', ...METHOD, calls: 'The parser.' }],
	},
};

/** Code of the project that no statement is about. */
const OTHER = ['// Sends invoices.', ...Array.from({ length: 12 }, (_, index) => `send(invoice${index});`)].join('\n');

/** Fails the test that reaches it. */
export const NEVER = () => assert.fail('this must not run');

/** What `build` uses to run the code of both commits. */
export const RUNNING = {
	openBrowser: async () => ({ close: async () => {}, version: () => '150' }),
	ensurePrepared: async () => ({ base: { state: 'ready' }, head: { state: 'ready' } }),
};

/**
 * Writes files of one commit of a run.
 *
 * @param {{ dir: string }} run The run.
 * @param {string} side `base` or `head`.
 * @param {Record<string, string>} files The text of each file, by its path.
 */
export function writeCommit(run, side, files) {
	for (const [path, text] of Object.entries(files)) {
		const file = join(commitDir(run.dir, side), path);

		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, text);
	}
}

/**
 * Creates the run, with both commits on disk.
 *
 * @returns {Record<string, any>} The run. Its folder is for the test to remove.
 */
export function newRun() {
	const patch = '@@ -0,0 +1,2 @@\n+one\n+const parsed = two(line);';
	const run = createRun({
		repo: 'o/r',
		number: 7,
		title: 'Add parser',
		body: 'It adds a parser.',
		commits: [],
		issues: [],
		author: 'sam',
		baseRef: 'main',
		baseSha: 'a'.repeat(40),
		headSha: 'b'.repeat(40),
		files: [{ path: 'a.ts', status: 'added', additions: 2, deletions: 0, patch }],
		app: null,
		verdicts: { 'code-tour': { applies: true, reason: 'x' } },
		trusted: false,
		// Where the computer has no limits, a test that trusts the code agrees to run it without them.
		unconfined: !canConfine(),
		results: {},
	});

	writeCommit(run, 'base', { 'invoices.ts': OTHER });
	writeCommit(run, 'head', { 'a.ts': 'one\nconst parsed = two(line);\n', 'invoices.ts': OTHER });

	return run;
}

/** Stands in for GitHub, which nothing has to ask. */
export const GITHUB = { readFile: async () => null, list: async () => [], download: NEVER };

/**
 * Writes the data file and builds.
 *
 * @param {Record<string, any>} run The run.
 * @param {Record<string, any>} data The data.
 * @param {object} [services] Replacements for what runs code, which nothing may reach without one.
 * @param {(line: string) => void} [report] Receives progress.
 * @returns {ReturnType<typeof build>} The results.
 */
export function buildWith(run, data, services = {}, report = () => {}) {
	writeFileSync(join(run.dir, 'data.json'), JSON.stringify(data));

	return build(run, report, {
		...GITHUB,
		openBrowser: NEVER,
		ensurePrepared: NEVER,
		serveSide: NEVER,
		canColour: () => false,
		env: {},
		...services,
	});
}

/**
 * Answers the audit of a run, and checks the answers.
 *
 * @param {Record<string, any>} run The run.
 * @param {(question: import('../lib/audit/questions.mjs').Question) => string} [answer] Answers one question. It finds each
 *     decoy, and approves the rest.
 * @param {object} [about] What to write in place of the name of the model and of the context.
 * @returns {ReturnType<typeof audit>} What came of it.
 */
export async function auditWith(run, answer, about = {}) {
	const questions = await questionsOf(run, openCommits(run, GITHUB));
	const answerOf = answer ?? (({ isDecoy }) => (isDecoy ? 'no: it is about something else' : 'yes'));
	const answers = Object.fromEntries(questions.map((question, index) => [index + 1, answerOf(question)]));

	writeFileSync(
		auditFiles(run.dir).answers,
		JSON.stringify({ audit: auditId(questions), by: 'Model 2', context: 'fresh', answers, ...about }),
	);

	return audit(run, GITHUB);
}
