import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { CHANGE, METHOD } from '../../test-support/forms.mjs';
import { createRun, loadRun } from '../core/run-state.mjs';
import { build, describeResults } from './build.mjs';

const GRAPH = {
	nodes: [
		{ id: 'a', label: 'A', shape: 'function', kind: 'new', why: 'Reads input.' },
		{ id: 'b', label: 'B', shape: 'module', kind: 'context' },
	],
	edges: [{ from: 'a', to: 'b' }],
	points: [],
};

const WALKED = { title: 'Read', from: 'a', to: 'b', before: 'Nothing.', after: 'Reads a line.' };

/** What the pull request changes: two behaviours, of which the second is shown nowhere. */
const BEHAVIOURS = [
	{ ...CHANGE.behaviours[0], files: ['a.ts'] },
	{ ...CHANGE.behaviours[0], id: 'close', files: ['a.ts'] },
];

const DATA = {
	madeWith: { model: 'Model 1', effort: 'low' },
	change: { ...CHANGE, behaviours: BEHAVIOURS },
	'code-tour': {
		summary: 'Adds a parser.',
		verify: [{ covers: ['menu'], title: 'Empty', detail: 'None.', stops: [1] }],
		flow: null,
		stops: [{ title: 'Parser', file: 'a.ts', lines: [1, 2], note: 'Reads.' }],
	},
	architecture: {
		covers: ['menu'],
		title: 'Parser',
		summary: 'New part.',
		before: GRAPH,
		after: GRAPH,
		walk: [WALKED, WALKED],
		data: { skip: 'It reads the same lines.' },
	},
	performance: { note: 'Adds a parser.', timing: [{ name: 'Start', command: 'node a.js', ...METHOD }] },
};

const NEVER = () => assert.fail('this must not run');

let run;

beforeEach(() => {
	run = createRun({
		repo: 'o/r',
		number: 7,
		title: 'Add parser',
		author: 'sam',
		baseRef: 'main',
		baseSha: 'a'.repeat(40),
		headSha: 'b'.repeat(40),
		files: [{ path: 'a.ts', status: 'added', additions: 2, deletions: 0, patch: '@@ -0,0 +1,2 @@\n+one\n+two' }],
		app: null,
		verdicts: { 'code-tour': { applies: true, reason: 'x' } },
		trusted: false,
		results: {},
	});
});

afterEach(() => rmSync(run.dir, { recursive: true, force: true }));

/** Writes the data file and builds with GitHub replaced by one file. */
function buildWith(data, options = {}, services = {}, report = () => {}) {
	writeFileSync(join(run.dir, 'data.json'), JSON.stringify(data));

	const readFile = async (_repo, path) => (path === 'a.ts' ? 'one\ntwo\n' : null);

	return build(run, options, report, {
		readFile,
		openBrowser: NEVER,
		ensurePrepared: NEVER,
		serveSide: NEVER,
		env: {},
		...services,
	});
}

describe('build', () => {
	it('makes the pages that need no code, and runs none without approval', async () => {
		const results = await buildWith(DATA);

		assert.deepEqual(
			Object.entries(results).map(([name, { status }]) => [name, status]),
			[
				['code-tour', 'ready'],
				['architecture', 'ready'],
				['performance', 'skipped'],
			],
		);
		assert.match(results.performance.reason, /has not approved running code by sam/);
		assert.equal(results.architecture.reason, 'without a data diagram: It reads the same lines.');
		assert.match(readFileSync(results['code-tour'].file, 'utf8'), /class="changed" data-line="2">two/);
		assert.deepEqual(loadRun(run.dir).results, JSON.parse(JSON.stringify(results)));
	});

	it('lists every mistake of the data file and builds nothing', async () => {
		await assert.rejects(
			buildWith({ ...DATA, 'code-tour': { ...DATA['code-tour'], summary: '', stops: [] } }),
			({ message, exitCode }) => {
				assert.match(message, /summary: needs text[\s\S]*stops: has 0 items/);
				assert.equal(exitCode, 4);

				return true;
			},
		);
		assert.deepEqual(run.results, {});
	});

	it('explains a broken build of the application once per artifact, without stopping the others', async () => {
		run.trusted = true;

		const results = await buildWith(
			DATA,
			{},
			{
				openBrowser: async () => ({ close: async () => {} }),
				ensurePrepared: async () => ({
					base: { state: 'ready' },
					head: { state: 'failed', reason: '`npm run build` failed' },
				}),
			},
		);

		assert.equal(results.performance.reason, '`npm run build` failed');
		assert.equal(results.architecture.status, 'ready');
	});

	it('keeps what is done when the same data is built again, and removes what is no longer wanted', async () => {
		const first = await buildWith(DATA);

		writeFileSync(first['code-tour'].file, 'kept');

		const second = await buildWith({
			madeWith: DATA.madeWith,
			change: DATA.change,
			'code-tour': DATA['code-tour'],
		});

		assert.equal(readFileSync(second['code-tour'].file, 'utf8'), 'kept');
		assert.equal(existsSync(first.architecture.file), false);
	});

	it('keeps what is done when it is stopped halfway', async () => {
		const stopped = (line) => {
			if (line.includes('architecture')) {
				throw new Error('stopped');
			}
		};

		await assert.rejects(buildWith(DATA, {}, {}, stopped), /stopped/);
		run = loadRun(run.dir);

		assert.equal((await buildWith(DATA))['code-tour'].reused, true);
	});

	it('reports a mistake in these scripts as failed, with its stack', async () => {
		run.trusted = true;

		const openBrowser = () => Promise.reject(new TypeError('x is not a function'));
		const { performance } = await buildWith(DATA, {}, { openBrowser });

		assert.equal(performance.status, 'failed');
		assert.match(
			describeResults(run),
			/a fault in this skill:\n- performance: TypeError: x is not a function\n +at /,
		);
	});

	it('builds again when a file it would keep is gone, such as a video', async () => {
		await buildWith(DATA);
		run.results['code-tour'].video = join(run.dir, 'out', 'demo.mp4');

		const again = await buildWith(DATA);

		assert.equal(again['code-tour'].reused, undefined);
		assert.match(describeResults(run), /- code-tour: /);
	});

	it('keeps the pages that need no application when only its settings change', async () => {
		await buildWith(DATA);

		const again = await buildWith({ ...DATA, app: { build: 'make' } });

		assert.deepEqual(
			Object.entries(again).map(([name, { reused = false }]) => [name, reused]),
			[
				['code-tour', true],
				['architecture', true],
				['performance', false],
			],
		);
	});

	it('names the model, with the effort that Claude Code reports ahead of the one in the data', async () => {
		const footerOf = async (tool, env) => {
			const madeWith = { ...DATA.madeWith, tool };
			const results = await buildWith({ ...DATA, madeWith }, {}, { env });

			return /using Model 1 [^)]*\)/.exec(readFileSync(results['code-tour'].file, 'utf8'))?.[0];
		};

		assert.equal(await footerOf('Claude Code', {}), 'using Model 1 in Claude Code (low thinking effort)');
		assert.equal(
			await footerOf('Claude Code', { CLAUDE_EFFORT: 'max' }),
			'using Model 1 in Claude Code (max thinking effort)',
		);
		assert.equal(await footerOf('Codex', { CLAUDE_EFFORT: 'max' }), 'using Model 1 in Codex (low thinking effort)');
	});

	it('replaces a private value in the code it shows', async () => {
		const results = await buildWith(DATA, {}, { readFile: async () => 'mail = jo@company.io\n2\n' });

		assert.match(readFileSync(results['code-tour'].file, 'utf8'), /mail = \[REDACTED\]/);
	});

	it('refuses to save a page with a private value anywhere else', async () => {
		run.title = 'Write to jo@company.io';

		const results = await buildWith(DATA);

		assert.equal(results['code-tour'].status, 'skipped');
		assert.match(results['code-tour'].reason, /contains an email address/);
	});

	it('waits for the user after ten minutes, and goes on when told to', async () => {
		run.workedMs = 11 * 60_000;

		assert.equal((await buildWith(DATA))['code-tour'].status, 'waiting');
		assert.match(
			describeResults(run),
			/Ten minutes of work are used\. Not built yet: code-tour, architecture, performance/,
		);
		assert.equal((await buildWith(DATA, { proceed: true }))['code-tour'].status, 'ready');
	});
});

describe('describeResults', () => {
	it('says which artifacts show each behaviour, and which behaviour none shows', async () => {
		await buildWith(DATA);

		assert.match(
			describeResults(run),
			/What shows each behaviour:\n- menu: code-tour, architecture\n- close: no artifact shows it\. Add it to one, or tell the user why none can\n/,
		);
		run.workedMs = 11 * 60_000;
		await buildWith({ ...DATA, architecture: { ...DATA.architecture, title: 'Other' } });
		assert.doesNotMatch(describeResults(run), /What shows each behaviour/);
	});

	it('says why an artifact was never offered', async () => {
		run.verdicts['visual-diff'] = { applies: false, reason: 'no file of the interface changes' };
		await buildWith(DATA);

		assert.match(describeResults(run), /Not offered:\n- visual-diff: no file of the interface changes\n/);
	});

	it('names first what the user asked for and did not get, and what they ruled out', async () => {
		run.verdicts = {
			performance: { applies: true, asked: true },
			architecture: { applies: true },
			demo: { applies: false, ruledOut: true },
		};
		await buildWith({ ...DATA, architecture: { skip: 'Same parts.' } });

		assert.match(
			describeResults(run),
			/You asked for this, but it was not made:\n- performance: the user has not approved[^\n]*\n\nSkipped, as the data says:\n- architecture: Same parts\.\n\nLeft out, as you asked: demo\./,
		);
		await assert.rejects(buildWith({ ...DATA, demo: { skip: 'x' } }), /demo: was ruled out by the user/);
	});

	it('lists files, reasons and pictures', async () => {
		await buildWith({ ...DATA, demo: { skip: 'Nothing to show.' } });
		run.results['code-tour'].review = ['/tmp/x.jpg', '/tmp/y.jpg'];

		const text = describeResults(run);

		assert.match(text, /Ready \(2\):\n- code-tour: .*code-tour\.html \(\d+ kB\)/);
		assert.match(text, /Skipped, as the data says:[\s\S]*- demo: Nothing to show\./);
		assert.match(text, /Look at each of these once:\n- \/tmp\/x\.jpg\n- \/tmp\/y\.jpg/);

		run.results.demo.chosen = false;
		assert.match(describeResults(run), /Could not be made:[\s\S]*- demo/);

		run.results['code-tour'].reused = true;
		assert.ok(!describeResults(run).includes('x.jpg'));
	});
});
