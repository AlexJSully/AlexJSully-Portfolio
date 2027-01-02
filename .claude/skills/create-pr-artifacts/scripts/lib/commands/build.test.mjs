import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import {
	DATA,
	GRAPH,
	RUNNING,
	WALKED,
	auditWith,
	buildWith,
	newRun,
	writeCommit,
} from '../../test-support/build-run.mjs';
import { RECORDED, SERVICE, STAGE } from '../../test-support/forms.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { UNWATCHED } from '../core/processes/memory.mjs';
import { loadRun } from '../core/run-state.mjs';
import { serveSide } from '../project/workspace.mjs';
import { sumOf } from '../records/record.mjs';

/** How data goes, with what it is at each place. */
const FLOW = {
	nodes: GRAPH.nodes.map(({ why: _why, files: _files, ...node }) => ({
		...node,
		shape: 'documents',
	})),
	edges: GRAPH.edges,
};

/** A service that a stand-in plays, with a source that this data has. */
const RATES = { ...SERVICE, why: 'It is read.[^parser]' };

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

let run;

beforeEach(() => {
	run = newRun();
});

afterEach(() => rmSync(run.dir, { recursive: true, force: true }));

/** Returns the status of each artifact. */
const statusesOf = (results) => Object.entries(results).map(([name, { status }]) => [name, status]);

/** Returns which artifacts were kept from an earlier build. */
const keptOf = (results) => Object.entries(results).map(([name, { reused = false }]) => [name, reused]);

describe('build', () => {
	it('makes the pages that need no code, and runs none without approval', async () => {
		const results = await buildWith(run, DATA);

		assert.deepEqual(statusesOf(results), [
			['code-tour', 'draft'],
			['architecture', 'draft'],
			['performance', 'skipped'],
		]);
		assert.match(results.performance.reason, /has not approved running code by sam/);
		assert.equal(results.architecture.reason, 'without a data diagram: It stores no data.');
		assert.match(readFileSync(results['code-tour'].file, 'utf8'), /class="changed" data-line="2">const parsed/);
		assert.deepEqual(loadRun(run.dir).results, JSON.parse(JSON.stringify(results)));
	});

	it('colours the code of a page, and draws it again once the highlighter is installed', async () => {
		const lines = [];
		const plain = await buildWith(run, DATA, {}, (line) => lines.push(line));

		assert.ok(plain['code-tour'].isPlain);
		assert.equal(lines.filter((line) => /^Code has no colours, because highlight\.js is not/.test(line)).length, 1);

		const coloured = await buildWith(run, DATA, { canColour: () => true });
		const html = readFileSync(coloured['code-tour'].file, 'utf8');

		assert.match(html, /data-line="2"><span class="hl-ke">const<\/span> parsed = <span class="hl-ti">two</);
		assert.match(html, /<blockquote class="code" translate="no"><span class="hl-ke">const<\/span> parsed/);
		assert.match(
			html,
			/<p>Used for this page: <a href="#[^"]+">highlight\.js [\d.]+<\/a>; <a href="#[^"]+">Octicons/,
		);
		assert.equal(coloured['code-tour'].isRedrawn, true);
		assert.equal((await buildWith(run, DATA, { canColour: () => true }))['code-tour'].reused, true);
	});

	it('refuses an artifact without the reason why it was made, or with a long one', async () => {
		const withReason = (chosen) => ({ ...DATA, architecture: { ...DATA.architecture, chosen } });

		await assert.rejects(buildWith(run, withReason(undefined)), /architecture\.chosen/);
		await assert.rejects(buildWith(run, withReason(`${'x'.repeat(160)}.`)), /architecture\.chosen[^\n]*160/);
	});

	it('gives the pages the look of the project, and makes them again when it is turned off', async () => {
		const light = { page: '#ffffff', fg: '#111111', accent: '#aa2200' };

		run.looks = { app: null, change: { dir: '', name: 'Shop', source: 'its style sheets', light }, changeDir: '' };

		const styled = await buildWith(run, DATA);

		assert.match(readFileSync(styled.architecture.file, 'utf8'), /--page:#ffffff/);
		assert.match(run.look, /^Look: that of Shop \([^)]*\) for code-tour, architecture\. /);

		const plain = await buildWith(run, { ...DATA, look: { skip: 'Another design.' } });

		assert.ok(!plain.architecture.reused);
		assert.doesNotMatch(readFileSync(plain.architecture.file, 'utf8'), /--page:#ffffff/);
		assert.ok(!run.look);
	});

	it('makes each page of a recorded situation from the running code, and says which behaviour it shows', async () => {
		const program = (tries) => `
			if (process.argv[2]) {
				const read = (name) => JSON.parse(require('node:fs').readFileSync('demo/' + name + '.json', 'utf8'));
				const rows = ['a1', 'a2'].map(read);
				console.log('stage a: ' + JSON.stringify(rows));
				console.log('stage b: ' + JSON.stringify(rows.filter(({ total }) => ${tries} === 1 || total < 1)));
			}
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
			mkdirSync(join(run.dir, side, 'demo'), { recursive: true });
			writeFileSync(join(run.dir, side, 'a.cjs'), program(tries));
			// The preparation of the commits, which this test leaves out, writes these.
			RECORDED.inputs.forEach(({ path, text }) => writeFileSync(join(run.dir, side, path), text));
		}

		writeCommit(run, 'base', { 'a.ts': 'one\n' });

		const names = ['network', 'bug-fix', 'architecture'];

		run.verdicts = Object.fromEntries(names.map((name) => [name, { applies: true, reason: 'x' }]));
		run.trusted = true;
		run.app = NODE_APP;

		const { madeWith, change, sources } = DATA;
		const place = { file: 'a.ts', lines: [1, 1] };
		const command = 'node a.cjs';
		const results = await buildWith(
			run,
			{
				madeWith,
				sources,
				change: { ...change, calls: ['Rates'], data: ['orders'], fixes: 'No rate was found.' },
				network: {
					chosen: 'asked',
					summary: 'x[^run]',
					services: [RATES],
					cases: [{ covers: ['menu'], title: 'It fails', command }],
				},
				'bug-fix': {
					chosen: 'asked',
					title: 'No rate',
					reported: 'x[^parser]',
					cause: { text: 'x', ...place },
					fix: { text: 'x', ...place },
					guard: null,
					services: [RATES],
					cases: [
						{
							covers: ['menu'],
							title: 'It fails',
							command,
							data: { skip: 'It fails for any data.[^parser]' },
							expect: { has: 'rate found', exit: 0, why: 'It asks for one.[^parser]' },
						},
					],
				},
				architecture: {
					chosen: 'asked',
					...DATA.architecture,
					covers: ['close'],
					data: {
						summary: 'x[^parser]',
						before: FLOW,
						after: FLOW,
						walk: [WALKED],
						recorded: {
							inputs: RECORDED.inputs.map((input) => ({ ...input, why: 'It is read.[^parser]' })),
							command: `${command} quiet`,
							key: 'id',
							services: [RATES],
							stages: [STAGE, { ...STAGE, box: 'b', role: 'sink' }].map((stage) => ({
								...stage,
								...place,
							})),
						},
					},
					walk: [WALKED, WALKED].map((step) => ({ ...step, dataStep: null })),
				},
			},
			RUNNING,
		);

		assert.deepEqual(
			names.map((name) => [results[name].status, results[name].reason, results[name].covers]),
			[
				['draft', '"It fails": 2 calls instead of 1; 1 retry after a failure, and none before', ['menu']],
				['draft', '"It fails": wrong in 5 of 5 runs before, right in all 5 after', ['menu']],
				['draft', '1 of 2 records is treated differently; 1 reaches the end, and 2 did before', ['close']],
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

		writeCommit(run, 'base', { 'a.ts': 'one\n' });

		run.verdicts = Object.fromEntries(['network', 'bug-fix'].map((name) => [name, { applies: true, reason: 'x' }]));
		run.trusted = true;
		run.app = NODE_APP;

		const place = { file: 'a.ts', lines: [1, 1] };
		const situation = { covers: ['menu'], title: 'It fails' };
		const results = await buildWith(
			run,
			{
				madeWith: DATA.madeWith,
				sources: DATA.sources,
				change: { ...DATA.change, calls: ['Rates'], fixes: 'No rate was found.' },
				network: {
					chosen: 'asked',
					summary: 'x[^run]',
					services: [RATES],
					cases: [{ ...situation, command: 'node a.cjs /rates' }],
				},
				'bug-fix': {
					chosen: 'asked',
					title: 'No rate',
					reported: 'x[^parser]',
					cause: { text: 'x', ...place },
					fix: { text: 'x', ...place },
					guard: null,
					services: [RATES],
					cases: [
						{
							...situation,
							command: 'node a.cjs /other',
							data: { skip: 'It fails for any data.[^parser]' },
							expect: { exit: 0, why: 'It asks for one.[^parser]' },
						},
					],
				},
			},
			RUNNING,
		);

		assert.equal(results['bug-fix'].status, 'skipped');
		assert.match(results['bug-fix'].reason, /nothing answers `GET \/other` of "Rates"/);
		assert.equal(results.network.status, 'draft');
	});

	it('stops for requests that a measurement found to differ until something shows them, and builds the rest once', async () => {
		for (const [side, more] of [
			['base', ''],
			['head', '<script src="more.js"></script>'],
		]) {
			mkdirSync(join(run.dir, side), { recursive: true });
			writeFileSync(join(run.dir, side, 'index.html'), `<h1>Hello</h1>${more}`);
			writeFileSync(join(run.dir, side, 'more.js'), '1');
		}

		run.trusted = true;
		run.app = { ...NODE_APP, kind: 'static' };
		run.verdicts = Object.fromEntries(
			['performance', 'network'].map((name) => [name, { applies: true, reason: 'x' }]),
		);

		const { madeWith, sources } = DATA;
		const change = { ...DATA.change, calls: [] };
		const page = { path: '/', input: 'Nothing.', leavesOut: 'The rest.', covers: ['menu'], synthetic: null };
		const data = { madeWith, change, sources, performance: { chosen: 'asked', note: 'x[^parser]', page } };
		const services = { ...RUNNING, openBrowser: openTestBrowser, serveSide };
		const attempt = (network) => buildWith(run, network ? { ...data, network } : data, services);
		const asksForNetwork = ({ message, exitCode }) =>
			exitCode === EXIT.invalidData && /network/.test(message) && /found other requests/.test(message);

		await assert.rejects(
			attempt(),
			(error) => asksForNetwork(error) && /script \/more\.js, 0 before/.test(error.message),
		);
		await assert.rejects(attempt({ skip: 'It is one file.' }), asksForNetwork);

		const results = await attempt({ skip: 'It loads the parser.[^parser]' });

		assert.equal(results.performance.reused, true);
		assert.equal(results.network.reason, 'It loads the parser.');
	});

	it('lists every mistake of the data file and builds nothing', async () => {
		await assert.rejects(
			buildWith(run, { ...DATA, 'code-tour': { ...DATA['code-tour'], summary: '', stops: [] } }),
			({ message, exitCode }) => {
				assert.match(message, /summary: needs text[\s\S]*stops: has 0 items/);
				assert.equal(exitCode, 4);

				return true;
			},
		);
		assert.deepEqual(run.results, {});
	});

	it('remembers the data of the last build that finished, and not that of one that was refused', async () => {
		const sumNow = () => sumOf(readFileSync(join(run.dir, 'data.json')));

		await buildWith(run, DATA);

		const built = sumNow();

		assert.equal(loadRun(run.dir).builtFrom, built);
		await assert.rejects(buildWith(run, { ...DATA, change: {} }), { exitCode: EXIT.invalidData });
		assert.notEqual(sumNow(), built);
		assert.equal(loadRun(run.dir).builtFrom, built);
	});

	it('explains a broken build of the application once per artifact, without stopping the others', async () => {
		run.trusted = true;

		const results = await buildWith(run, DATA, {
			openBrowser: async () => ({ close: async () => {} }),
			ensurePrepared: async () => ({
				base: { state: 'ready' },
				head: { state: 'failed', reason: '`npm run build` failed' },
			}),
		});

		assert.equal(results.performance.reason, '`npm run build` failed');
		assert.equal(results.architecture.status, 'draft');
	});

	it('keeps what is done when the same data is built again, and removes what is no longer wanted', async () => {
		const first = await buildWith(run, DATA);
		const { madeWith, change, sources, 'code-tour': tour } = DATA;
		const second = await buildWith(run, { madeWith, change, sources, 'code-tour': tour });

		assert.deepEqual(keptOf(second), [['code-tour', true]]);
		assert.equal(existsSync(second['code-tour'].file), true);
		assert.equal(existsSync(first.architecture.file), false);
	});

	it('makes a page again when its record was changed by hand', async () => {
		await buildWith(run, DATA);
		writeFileSync(join(run.dir, 'records', 'code-tour.json'), '{}');

		assert.deepEqual(keptOf(await buildWith(run, DATA)).slice(0, 2), [
			['code-tour', false],
			['architecture', true],
		]);
	});

	it('makes a page again when it, its draft or its video was changed by hand', async () => {
		await buildWith(run, DATA);
		writeFileSync(run.results.architecture.file, 'x');
		assert.equal((await buildWith(run, DATA)).architecture.reused, undefined);

		await auditWith(run);
		writeFileSync(run.results['code-tour'].file, 'x');

		const again = await buildWith(run, DATA);

		assert.deepEqual(keptOf(again).slice(0, 2), [
			['code-tour', false],
			['architecture', true],
		]);
		assert.equal(again['code-tour'].status, 'ready', 'what it states was approved before');
		assert.match(readFileSync(again['code-tour'].file, 'utf8'), /Adds a parser/);

		const video = join(run.dir, 'out', 'demo.mp4');

		writeFileSync(video, 'filmed');
		Object.assign(run.results['code-tour'], {
			video,
			sums: { ...again['code-tour'].sums, video: sumOf('filmed') },
		});
		assert.equal((await buildWith(run, DATA))['code-tour'].reused, true);
		writeFileSync(video, 'another');

		const { isRedrawn, video: kept } = (await buildWith(run, DATA))['code-tour'];

		assert.deepEqual([isRedrawn, kept], [false, undefined], 'nothing of the old video is taken');
	});

	it('lets no audit finish the drafts of a build that was stopped halfway', async () => {
		await buildWith(run, DATA);

		const changed = { ...DATA, 'code-tour': { ...DATA['code-tour'], summary: 'Fixes all.[^parser]' } };
		const stopped = (line) => {
			if (line.includes('performance')) {
				throw new Error('stopped');
			}
		};

		await assert.rejects(buildWith(run, changed, {}, stopped), /stopped/);
		run = loadRun(run.dir);
		await assert.rejects(auditWith(run), /statements\.json is not what build wrote\. Run build again\./);
	});

	it('draws a page again without measuring it when only a statement is corrected', async () => {
		for (const side of ['base', 'head']) {
			mkdirSync(join(run.dir, side), { recursive: true });
			// The count is outside both commits, whose files are put back after every run, and where a command may write.
			writeFileSync(join(run.dir, side, 'a.cjs'), "require('node:fs').appendFileSync('../home/runs', 'x');");
		}

		run.trusted = true;
		run.app = { ...NODE_APP, start: 'npm start' };
		run.verdicts = { performance: { applies: true, reason: 'x' } };

		const { madeWith, change, sources, performance } = DATA;
		const { command: _command, perRun: _perRun, ...method } = performance.timing[0];
		const failing = { ...method, name: 'Answer', request: '/' };
		const services = {
			...RUNNING,
			serveSide: async () => {
				throw new CliError('`npm start` did not serve a page:\nport 80 is taken');
			},
		};
		const withNote = (note, command = 'node a.cjs') =>
			buildWith(
				run,
				{
					madeWith,
					change,
					sources,
					performance: { chosen: 'asked', note, timing: [{ ...performance.timing[0], command }, failing] },
				},
				services,
			);
		const runs = () => readFileSync(join(run.dir, 'home', 'runs'), 'utf8').length;

		const first = (await withNote('Adds a parser.[^parser]')).performance;

		assert.deepEqual([first.status, first.failures.length], ['draft', 1]);

		const measured = runs();
		const corrected = await withNote('Adds one parser.[^parser]');

		assert.equal(runs(), measured);
		assert.equal(corrected.performance.isRedrawn, true);
		assert.deepEqual(corrected.performance.failures, first.failures);
		assert.match(readFileSync(corrected.performance.file, 'utf8'), /Adds one parser\./);
		await withNote('Adds one parser.[^parser]', 'node a.cjs again');
		assert.ok(runs() > measured);
	});

	it('leaves a page in the drafts until its audit, and keeps what was approved', async () => {
		const drafts = await buildWith(run, DATA);

		assert.match(readFileSync(drafts['code-tour'].file, 'utf8'), /Draft, not checked yet/);
		assert.deepEqual(readdirSync(join(run.dir, 'out')), []);

		await auditWith(run);
		assert.deepEqual(readdirSync(join(run.dir, 'out')).toSorted(), ['architecture.html', 'code-tour.html']);
		assert.deepEqual(readdirSync(join(run.dir, 'draft')), []);
		assert.deepEqual(statusesOf(await buildWith(run, DATA)).slice(0, 2), [
			['code-tour', 'ready'],
			['architecture', 'ready'],
		]);

		// The title above a statement is judged with it, so another one is asked about again.
		const renamed = { ...DATA, architecture: { ...DATA.architecture, title: 'Reader' } };

		assert.deepEqual(statusesOf(await buildWith(run, renamed)).slice(0, 2), [
			['code-tour', 'ready'],
			['architecture', 'draft'],
		]);
		await buildWith(run, DATA);

		const restated = { ...DATA, 'code-tour': { ...DATA['code-tour'], summary: 'Adds one.[^parser]' } };

		assert.deepEqual(statusesOf(await buildWith(run, restated)).slice(0, 2), [
			['code-tour', 'draft'],
			['architecture', 'ready'],
		]);
		assert.deepEqual(readdirSync(join(run.dir, 'out')), ['architecture.html']);
	});

	it('makes an architecture whose records were not recorded again, and any other only once', async () => {
		const flow = { summary: 'x[^parser]', before: FLOW, after: { ...FLOW, edges: [] }, walk: [WALKED] };
		const walk = [WALKED, WALKED].map((step) => ({ ...step, dataStep: null }));
		const recorded = {
			inputs: RECORDED.inputs.map((input) => ({ ...input, why: 'It is read.[^parser]' })),
			command: 'node a.cjs',
			key: 'id',
			stages: [STAGE, { ...STAGE, box: 'b', role: 'sink' }],
		};
		const withData = (data) => ({ ...DATA, architecture: { ...DATA.architecture, walk, data } });
		const first = await buildWith(run, withData({ ...flow, recorded }));

		assert.equal(first.architecture.status, 'draft');
		assert.match(
			first.architecture.reason,
			/^without a data diagram: the user has not approved running code by sam/,
		);
		assert.deepEqual(Object.keys(first), ['code-tour', 'architecture', 'performance']);
		assert.ok(!(await buildWith(run, withData({ ...flow, recorded }))).architecture.reused);

		await buildWith(run, withData({ skip: 'No command reaches it.[^parser]' }));
		assert.equal(
			(await buildWith(run, withData({ skip: 'No command reaches it.[^parser]' }))).architecture.reused,
			true,
		);
	});

	it('keeps what is done when it is stopped halfway', async () => {
		const stopped = (line) => {
			if (line.includes('architecture')) {
				throw new Error('stopped');
			}
		};

		await assert.rejects(buildWith(run, DATA, {}, stopped), /stopped/);
		run = loadRun(run.dir);

		assert.equal((await buildWith(run, DATA))['code-tour'].reused, true);
	});

	it('starts nothing heavy with too little memory, keeps the other pages, and makes the rest next time', async () => {
		const memory = {
			...UNWATCHED,
			require: () => {
				throw new CliError('only 1.0 GB of memory is free', EXIT.lowMemory);
			},
		};

		run.trusted = true;

		const results = await buildWith(run, DATA, { memory });

		assert.equal(results['code-tour'].status, 'draft');
		assert.deepEqual(results.performance.status, 'stopped');
		assert.equal(results.performance.reason, 'only 1.0 GB of memory is free');
	});

	it('says that memory ran low, and not what broke when the work was stopped', async () => {
		let reason = null;
		const memory = { ...UNWATCHED, reason: () => reason };
		const ensurePrepared = async () => {
			reason = 'it was stopped to protect this computer';

			throw new TypeError('the browser has closed');
		};

		run.trusted = true;

		const { performance } = await buildWith(run, DATA, {
			openBrowser: RUNNING.openBrowser,
			memory,
			ensurePrepared,
		});

		assert.deepEqual([performance.status, performance.reason], ['stopped', reason]);
	});

	it('makes no page of what was measured until memory ran low', async () => {
		let reason = null;
		const memory = { ...UNWATCHED, reason: () => reason };
		const { madeWith, change, sources, performance } = DATA;
		const timing = [{ ...performance.timing[0], command: 'node a.cjs' }];

		for (const side of ['base', 'head']) {
			mkdirSync(join(run.dir, side), { recursive: true });
			writeFileSync(join(run.dir, side, 'a.cjs'), '');
		}

		run.trusted = true;
		run.app = NODE_APP;
		run.verdicts = { performance: { applies: true, reason: 'x' } };

		const results = await buildWith(
			run,
			{
				madeWith,
				change,
				sources,
				performance: { chosen: 'asked', note: 'Adds one.[^parser]', timing },
			},
			{
				openBrowser: RUNNING.openBrowser,
				memory,
				ensurePrepared: () => {
					reason = 'it was stopped to protect this computer';

					return RUNNING.ensurePrepared();
				},
			},
		);

		assert.deepEqual([results.performance.status, results.performance.reason], ['stopped', reason]);
	});

	it('reports a mistake in these scripts as failed, with its stack', async () => {
		run.trusted = true;

		const openBrowser = () => Promise.reject(new TypeError('x is not a function'));
		const { performance } = await buildWith(run, DATA, { openBrowser });

		assert.equal(performance.status, 'failed');
		assert.match(performance.reason, /^TypeError: x is not a function\n +at /);
	});

	it('builds again when a file it would keep is gone, such as a video', async () => {
		await buildWith(run, DATA);
		run.results['code-tour'].video = join(run.dir, 'out', 'demo.mp4');

		const again = await buildWith(run, DATA);

		assert.equal(again['code-tour'].reused, undefined);
	});

	it('draws a page again when the scripts draw it another way by now, and keeps the others', async () => {
		await buildWith(run, DATA);
		run.results['code-tour'].drawn = 'what an earlier version drew';

		const again = await buildWith(run, DATA);

		assert.deepEqual(keptOf(again).slice(0, 2), [
			['code-tour', false],
			['architecture', true],
		]);
	});

	it('keeps the pages that need no application when only its settings change', async () => {
		await buildWith(run, DATA);

		const again = await buildWith(run, { ...DATA, app: { build: 'make' } });

		assert.deepEqual(keptOf(again), [
			['code-tour', true],
			['architecture', true],
			['performance', false],
		]);
	});

	it('makes what runs the application again when the scene that it starts from changes', async () => {
		await buildWith(run, DATA);

		const again = await buildWith(run, {
			...DATA,
			scene: { about: 'one map', synthetic: true, set: 'game.look(30)' },
		});

		assert.deepEqual(keptOf(again), [
			['code-tour', true],
			['architecture', true],
			['performance', false],
		]);
	});

	it('names the model, with the effort that Claude Code reports ahead of the one in the data', async () => {
		const footerOf = async (tool, env) => {
			const madeWith = { ...DATA.madeWith, tool };
			const results = await buildWith(run, { ...DATA, madeWith }, { env });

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
		writeCommit(run, 'head', { 'a.ts': 'mail = jo@company.io\nconst parsed = two(line);\n' });

		const results = await buildWith(run, DATA);

		assert.match(readFileSync(results['code-tour'].file, 'utf8'), /mail = \[REDACTED\]/);
	});

	it('keeps no record of what a program printed about somebody who can be real', async () => {
		const measured = { figures: 'Called 555-234-5678 from 8.8.8.8' };
		const data = {
			...DATA,
			performance: { ...DATA.performance, timing: [{ ...DATA.performance.timing[0], command: 'node b.mjs' }] },
		};

		run.trusted = true;
		run.app = NODE_APP;

		for (const side of ['base', 'head']) {
			mkdirSync(join(run.dir, side), { recursive: true });
			writeFileSync(join(run.dir, side, 'b.mjs'), `console.log(${JSON.stringify(measured.figures)});`);
		}

		const { performance } = await buildWith(run, data, RUNNING);

		assert.equal(performance.status, 'skipped');
		assert.match(
			performance.reason,
			/^what the scripts recorded holds a phone number and a public network address/,
		);
		assert.doesNotMatch(performance.reason, /234-5678|8\.8\.8\.8/);
		assert.ok(!existsSync(join(run.dir, 'records', 'performance.json')));
	});

	it('keeps no record when a command that failed printed what can be about a real person', async () => {
		const [timing] = DATA.performance.timing;
		const commands = ['node good.cjs', 'node bad.cjs'];
		const data = {
			...DATA,
			performance: {
				...DATA.performance,
				timing: commands.map((command) => ({ ...timing, name: command, command })),
			},
		};

		run.trusted = true;
		run.app = NODE_APP;

		for (const side of ['base', 'head']) {
			mkdirSync(join(run.dir, side), { recursive: true });
			writeFileSync(join(run.dir, side, 'good.cjs'), 'setTimeout(() => {}, 60);');
			writeFileSync(join(run.dir, side, 'bad.cjs'), "console.error('Called 555-234-5678'); process.exit(1);");
		}

		const { performance } = await buildWith(run, data, RUNNING);

		assert.match(performance.reason, /^what the scripts recorded holds a phone number/);
		assert.doesNotMatch(performance.reason, /234-5678/);
	});

	it('says nothing about a real person when it says why a page was not made, or is only a part', async () => {
		const flow = {
			summary: 'x[^parser]',
			before: FLOW,
			after: { ...FLOW, edges: [] },
			walk: [WALKED],
			recorded: {
				inputs: RECORDED.inputs.map((input) => ({ ...input, why: 'It is read.[^parser]' })),
				command: 'node a.cjs',
				key: 'id',
				stages: [STAGE, { ...STAGE, box: 'b', role: 'sink' }],
			},
		};
		const walk = [WALKED, WALKED].map((step) => ({ ...step, dataStep: null }));
		const data = { ...DATA, architecture: { ...DATA.architecture, walk, data: flow } };

		run.trusted = true;

		for (const [Kind, status] of [
			[CliError, 'skipped'],
			[TypeError, 'failed'],
		]) {
			const openBrowser = () => Promise.reject(new Kind('no order of 555-234-5678'));
			const { performance, architecture } = await buildWith(run, data, { openBrowser });

			assert.equal(performance.status, status);
			assert.match(performance.reason, /no order of \[a phone number, left out\]/);
			assert.match(architecture.reason, /no order of \[a phone number, left out\]/);
		}
	});

	it('refuses to save a page with a private value anywhere else', async () => {
		run.baseRef = 'for-jo@company.io';

		const results = await buildWith(run, DATA);

		assert.equal(results['code-tour'].status, 'skipped');
		assert.match(results['code-tour'].reason, /contains an email address/);
	});

	it('makes every artifact however long the run has worked', async () => {
		run.workedMs = 60 * 60_000;

		const results = await buildWith(run, DATA);

		assert.deepEqual([results['code-tour'].status, results.architecture.status], ['draft', 'draft']);
		assert.match(results.performance.reason, /sam/);
	});
});
