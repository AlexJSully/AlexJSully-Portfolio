import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { CHANGE, METHOD, SERVICE, STAGE } from '../../test-support/forms.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { UNWATCHED } from '../core/memory.mjs';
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

/** How data goes, with what it is at each place. */
const FLOW = {
	nodes: GRAPH.nodes.map(({ why: _why, ...node }) => ({ ...node, sample: ['a', 'b'] })),
	edges: GRAPH.edges,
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

/** Settings of a project that has only commands. */
const NODE_APP = {
	kind: 'node',
	dir: '',
	installDir: '',
	install: null,
	build: null,
	start: null,
	path: '/',
	env: {},
};

/** What `build` uses to run the code of both commits. */
const RUNNING = {
	openBrowser: async () => ({ close: async () => {} }),
	ensurePrepared: async () => ({ base: { state: 'ready' }, head: { state: 'ready' } }),
	readFile: async () => 'one\n',
};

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

	it('gives the pages the look of the project, and makes them again when it is turned off', async () => {
		const light = { page: '#ffffff', fg: '#111111', accent: '#aa2200' };

		run.looks = { app: null, change: { dir: '', name: 'Shop', source: 'its style sheets', light }, changeDir: '' };

		const styled = await buildWith(DATA);

		assert.match(readFileSync(styled.architecture.file, 'utf8'), /--page:#ffffff/);
		assert.match(describeResults(run), /\nLook: that of Shop \([^)]*\) for code-tour, architecture\. /);

		const plain = await buildWith({ ...DATA, look: { skip: 'Another design.' } });

		assert.ok(!plain.architecture.reused);
		assert.doesNotMatch(readFileSync(plain.architecture.file, 'utf8'), /--page:#ffffff/);
		assert.ok(!describeResults(run).includes('Look: '));
	});

	it('makes each page of a recorded situation from the running code, and says which behaviour it shows', async () => {
		const program = (tries) => `
			const rows = [{ id: 'a', total: 1 }, { id: 'b', total: -1 }];
			console.log('stage a: ' + JSON.stringify(rows));
			console.log('stage b: ' + JSON.stringify(rows.filter(({ total }) => ${tries} === 1 || total > 0)));
			(async () => {
				for (let turn = 0; turn < ${tries}; turn += 1) {
					if ((await fetch(process.env.RATES_URL + '/rates')).ok) return console.log('rate found');
				}
				process.exitCode = process.argv[2] ? 0 : 1;
			})();`;

		for (const [side, tries] of [
			['base', 1],
			['head', 2],
		]) {
			mkdirSync(join(run.dir, side), { recursive: true });
			writeFileSync(join(run.dir, side, 'a.cjs'), program(tries));
		}

		const names = ['network', 'bug-fix', 'architecture'];

		run.verdicts = Object.fromEntries(names.map((name) => [name, { applies: true, reason: 'x' }]));
		run.trusted = true;
		run.app = NODE_APP;

		const { madeWith, change } = DATA;
		const place = { file: 'a.ts', lines: [1, 1] };
		const command = 'node a.cjs';
		const results = await buildWith(
			{
				madeWith,
				change: { ...change, calls: ['Rates'], data: ['orders'], fixes: 'No rate was found.' },
				network: {
					summary: 'x',
					services: [SERVICE],
					cases: [{ covers: ['menu'], title: 'It fails', command }],
				},
				'bug-fix': {
					title: 'No rate',
					reported: 'x',
					cause: { text: 'x', ...place },
					fix: { text: 'x', ...place },
					guard: null,
					services: [SERVICE],
					cases: [{ covers: ['menu'], title: 'It fails', command, expect: { has: 'rate found', exit: 0 } }],
				},
				architecture: {
					...DATA.architecture,
					covers: ['close'],
					data: {
						summary: 'x',
						before: FLOW,
						after: { ...FLOW, nodes: [FLOW.nodes[0], { ...FLOW.nodes[1], sample: ['a'] }] },
						walk: [WALKED, WALKED],
						recorded: {
							input: 'x',
							command: `${command} quiet`,
							key: 'id',
							services: [SERVICE],
							stages: [STAGE, { ...STAGE, box: 'b', role: 'sink' }].map((stage) => ({
								...stage,
								...place,
							})),
						},
					},
					walk: [WALKED, WALKED].map((step) => ({ ...step, dataStep: null })),
				},
			},
			{},
			RUNNING,
		);

		assert.deepEqual(
			names.map((name) => [results[name].status, results[name].reason, results[name].covers]),
			[
				['ready', '"It fails": 2 calls instead of 1; 1 new attempt after a failure, and none before', ['menu']],
				['ready', '"It fails": wrong in 3 of 3 runs before, right in all 3 after', ['menu']],
				['ready', '1 of 2 records is treated differently; 1 reach the end, and 2 did before', ['close']],
			],
		);
	});

	it('goes on to the next page when a service got a call that nothing says how to answer', async () => {
		const program = (tries) => `(async () => {
			await fetch(process.env.RATES_URL + process.argv[2]);
			if (${tries} > 1) await fetch(process.env.RATES_URL + process.argv[2]);
		})();`;

		for (const [side, tries] of [
			['base', 1],
			['head', 2],
		]) {
			mkdirSync(join(run.dir, side), { recursive: true });
			writeFileSync(join(run.dir, side, 'a.cjs'), program(tries));
		}

		run.verdicts = Object.fromEntries(['network', 'bug-fix'].map((name) => [name, { applies: true, reason: 'x' }]));
		run.trusted = true;
		run.app = NODE_APP;

		const place = { file: 'a.ts', lines: [1, 1] };
		const situation = { covers: ['menu'], title: 'It fails' };
		const results = await buildWith(
			{
				madeWith: DATA.madeWith,
				change: { ...DATA.change, calls: ['Rates'], fixes: 'No rate was found.' },
				network: {
					summary: 'x',
					services: [SERVICE],
					cases: [{ ...situation, command: 'node a.cjs /rates' }],
				},
				'bug-fix': {
					title: 'No rate',
					reported: 'x',
					cause: { text: 'x', ...place },
					fix: { text: 'x', ...place },
					guard: null,
					services: [SERVICE],
					cases: [{ ...situation, command: 'node a.cjs /other', expect: { exit: 0 } }],
				},
			},
			{},
			RUNNING,
		);

		assert.equal(results['bug-fix'].status, 'skipped');
		assert.match(results['bug-fix'].reason, /nothing answers `GET \/other` of "Rates"/);
		assert.equal(results.network.status, 'ready');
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

	it('makes an architecture whose records were not recorded again, and any other only once', async () => {
		const flow = { summary: 'x', before: FLOW, after: { ...FLOW, edges: [] }, walk: [WALKED, WALKED] };
		const walk = [WALKED, WALKED].map((step) => ({ ...step, dataStep: null }));
		const recorded = { input: 'x', command: 'node a.cjs', key: 'id', stages: [STAGE, { ...STAGE, box: 'b' }] };
		const withRecorded = (form) => ({
			...DATA,
			architecture: { ...DATA.architecture, walk, data: { ...flow, recorded: form } },
		});
		const first = await buildWith(withRecorded(recorded));

		assert.equal(first.architecture.status, 'ready');
		assert.match(
			first.architecture.reason,
			/^without recorded records: the user has not approved running code by sam/,
		);
		assert.deepEqual(Object.keys(first), ['code-tour', 'architecture', 'performance']);
		assert.ok(!(await buildWith(withRecorded(recorded))).architecture.reused);

		await buildWith(withRecorded({ skip: 'No command reaches it.' }));
		assert.equal((await buildWith(withRecorded({ skip: 'No command reaches it.' }))).architecture.reused, true);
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

	it('starts nothing heavy with too little memory, keeps the other pages, and makes the rest next time', async () => {
		const memory = {
			...UNWATCHED,
			require: () => {
				throw new CliError('only 1.0 GB of memory is free', EXIT.lowMemory);
			},
		};

		run.trusted = true;

		const results = await buildWith(DATA, {}, { memory });
		const printed = describeResults({ ...loadRun(run.dir), memory: { peak: 3 * 2 ** 30, available: 2 ** 30 } });

		assert.equal(results['code-tour'].status, 'ready');
		assert.deepEqual(results.performance.status, 'stopped');
		assert.match(
			printed,
			/Stopped, because memory is low:\n- performance: only 1\.0 GB of memory is free\n.*Tell the user/,
		);
		assert.match(printed, /Memory: this build used about 3\.0 GB at most, and 1\.0 GB is free now\./);
	});

	it('says that memory ran low, and not what broke when the work was stopped', async () => {
		let reason = null;
		const memory = { ...UNWATCHED, reason: () => reason };
		const ensurePrepared = async () => {
			reason = 'it was stopped to protect this computer';

			throw new TypeError('the browser has closed');
		};

		run.trusted = true;

		const { performance } = await buildWith(DATA, {}, { openBrowser: RUNNING.openBrowser, memory, ensurePrepared });

		assert.deepEqual([performance.status, performance.reason], ['stopped', reason]);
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

	it('makes what runs the application again when the scene that it starts from changes', async () => {
		await buildWith(DATA);

		const again = await buildWith({ ...DATA, scene: { about: 'one map', set: 'game.look(30)' } });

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
		run.baseRef = 'for-jo@company.io';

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

	it('asks once why a change lacks what its subject usually has, and refuses nothing', async () => {
		const about = (title) => ({
			...DATA,
			change: { ...DATA.change, about: ['data'] },
			architecture: { ...DATA.architecture, title },
		});

		assert.equal((await buildWith(about('One'))).architecture.status, 'ready');
		assert.match(describeResults(run), /Answer these once, for yourself:\n- The change is about data, and/);
		await buildWith(about('Two'));
		assert.doesNotMatch(describeResults(run), /Answer these once/);
	});

	it('says which screen was chosen and why, when an artifact opens a page', async () => {
		const page = { covers: ['menu'], path: '/', input: 'No data.', leavesOut: 'Nothing.' };
		const withPage = { ...DATA, performance: { note: 'x', page } };
		const asked = { ...DATA.change, screen: { show: 'phone', reason: 'The user asked for it.' } };
		const shownFor = async (data, isMobileApp) => {
			run.isMobileApp = isMobileApp;
			await buildWith(data);

			return /\nShown on a [^\n]*/.exec(describeResults(run))?.[0].trim();
		};

		assert.equal(await shownFor(DATA, true), undefined);
		assert.match(await shownFor(withPage), /^Shown on a desktop: nothing says .*"screen":\{"show":"phone"/);
		assert.match(await shownFor(withPage, true), /^Shown on a phone: the application is a mobile app\./);
		assert.match(await shownFor({ ...withPage, change: asked }), /^Shown on a phone: The user asked for it\. If/);
	});

	it('makes a contract without running code, and says why there is none when nothing that others use changes', async () => {
		run.verdicts.contract = { applies: true, reason: 'x' };

		const entry = {
			covers: ['close'],
			notice: 'safe',
			where: 'The module',
			what: 'Names the second line.',
			after: { name: 'two', signature: 'two', file: 'a.ts', lines: [2, 2] },
		};
		const contract = { summary: 'One is new.', entries: [entry] };
		const naming = (publicChanges) => ({ ...DATA.change, publicChanges });

		await assert.rejects(buildWith({ ...DATA, change: naming(['two']) }), /contract: is missing/);

		const { contract: made } = await buildWith({ ...DATA, change: naming(['two']), contract });

		assert.deepEqual(
			[made.status, made.reason, made.covers],
			['ready', 'Nothing to change in your code, 1 safe change', ['close']],
		);
		await buildWith({ ...DATA, change: naming([]) });
		assert.match(describeResults(run), /Not offered:\n- contract: nothing that others call, set or read changes\n/);
	});

	it('finds where the repository still has a name that is gone, once its code is there', async () => {
		const patch = '@@ -1,2 +1,2 @@\n one\n-oldName\n+newName';
		const readFile = async (_repo, _path, sha) => (sha === run.baseSha ? 'one\noldName\n' : 'one\nnewName\n');
		const at = (name) => ({ name, signature: name, file: 'a.ts', lines: [2, 2] });
		const entry = {
			covers: ['menu'],
			where: 'The module',
			notice: 'build',
			find: 'oldName',
			use: 'newName',
			action: 'Call `newName` instead',
			calls: { before: 'oldName()', after: 'newName()' },
			ifNothing: 'The import fails.',
			what: 'Names the second line.',
			before: at('oldName'),
			after: at('newName'),
		};
		const data = {
			madeWith: DATA.madeWith,
			change: { ...DATA.change, publicChanges: ['oldName'] },
			contract: { summary: 'One is renamed.', entries: [entry] },
		};
		const pageFor = async (title) => {
			data.contract.summary = title;

			const { contract } = await buildWith(data, {}, { readFile });

			return readFileSync(contract.file, 'utf8');
		};

		run.files = [{ path: 'a.ts', status: 'modified', additions: 1, deletions: 1, patch }];
		run.verdicts = { contract: { applies: true, reason: 'x' } };
		assert.doesNotMatch(await pageFor('Not there yet.'), /this repository|This repository/);

		mkdirSync(join(run.dir, 'head', 'docs'), { recursive: true });
		writeFileSync(join(run.dir, 'head.downloaded'), 'x');
		assert.match(await pageFor('Nowhere.'), /The old name is nowhere else in this repository/);
		writeFileSync(join(run.dir, 'head', 'docs', 'use.md'), 'Call it:\noldName()\n');
		assert.match(await pageFor('In one file.'), /the old name is still in <a [^>]*\/docs\/use\.md#L2-L2">/);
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
