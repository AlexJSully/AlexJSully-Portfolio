import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { lock } from './lib/core/processes/lock.mjs';
import { run as runProcess } from './lib/core/processes/processes.mjs';
import { createRun, loadRun } from './lib/core/run-state.mjs';
import { DATA as PAGES, newRun } from './test-support/build-run.mjs';
import { CHANGE } from './test-support/forms.mjs';

const DATA = {
	madeWith: { model: 'unknown' },
	change: { ...CHANGE, behaviours: [{ ...CHANGE.behaviours[0], files: ['a.ts'] }] },
};

const CLI = resolve(import.meta.dirname, 'create-pr-artifacts.mjs');
const cli = (...args) => runProcess(process.execPath, [CLI, ...args]);

/** Runs a command with a cache folder of its own, so that no real build of this computer is in its way. */
async function cliApart(cache, args, env = {}) {
	return runProcess(process.execPath, [CLI, ...args], {
		env: { ...process.env, CREATE_PR_ARTIFACTS_CACHE: cache, ...env },
		timeoutMs: 30_000,
	});
}

const saved = createRun({
	repo: 'o/r',
	number: 7,
	title: 'x',
	body: '',
	commits: [],
	issues: [],
	author: 'robin',
	trusted: false,
	results: {},
	verdicts: {},
	files: [{ path: 'a.ts', status: 'modified' }],
	app: null,
	baseSha: 'a',
	headSha: 'b',
});

const WITHOUT_SCRIPTS = process.platform === 'win32' && 'Windows does not run a shell script as `gh`';

/** Runs a command with a `gh` that is signed in and answers with these cases of a shell script. */
async function cliWith(cases, args, env = {}) {
	const bin = mkdtempSync(join(tmpdir(), 'gh-'));

	writeFileSync(
		join(bin, 'gh'),
		`#!/bin/sh\ncase "$*" in auth*) ;; extension*) echo github/gh-pr-artifact ;; ${cases} esac\n`,
		{ mode: 0o755 },
	);

	try {
		return await runProcess(process.execPath, [CLI, ...args], {
			env: { ...process.env, ...env, PATH: `${bin}${delimiter}${process.env.PATH}` },
			timeoutMs: 30_000,
		});
	} finally {
		rmSync(bin, { recursive: true, force: true });
	}
}

/** The cases with which `gh` answers all that `collect` asks. */
const ANSWERS = [
	[
		'*"pr view"*',
		{
			title: 'x',
			author: { login: 'robin' },
			state: 'OPEN',
			url: 'https://github.com/o/r/pull/7',
			baseRefName: 'main',
			baseRefOid: 'a',
			headRefOid: 'b',
			isCrossRepository: false,
			commits: [],
			closingIssuesReferences: [],
		},
	],
	['*"/files?"*', [[{ filename: 'a.html', status: 'modified', additions: 1, deletions: 0, patch: '+a' }]]],
	['*"api user"*', 'sam'],
	['*"repo view"*', { viewerPermission: 'READ' }],
	['*compare*', 'a'],
	['*trees*', 'a.html'],
]
	.map(([asked, answer]) => `${asked}) echo '${typeof answer === 'string' ? answer : JSON.stringify(answer)}' ;;`)
	.join(' ');

/** Runs `collect` that way. */
const collectWith = (cases) => cliWith(cases, ['collect', '7', '--repo', 'o/r']);

/** The cache folder of the commands whose exit codes are checked. */
const apart = mkdtempSync(join(tmpdir(), 'cache-'));

after(() => {
	for (const dir of [saved.dir, apart]) {
		rmSync(dir, { recursive: true, force: true });
	}
});

describe('create-pr-artifacts', () => {
	it('explains itself, with every exit code', async () => {
		const { status, stdout } = await cli('--help');

		assert.equal(status, 0);
		assert.match(
			stdout,
			/Exit codes\n {2}0 {2}done[\s\S]*6 {2}the pull request has a new commit[\s\S]*9 {2}drafts wait for their audit/,
		);
	});

	it('says what publishing writes to GitHub', async () => {
		const { stdout } = await cli('--help');

		assert.match(stdout, /Artifacts tab[\s\S]*no branch, commit, tag,\s+release or comment/);
	});

	for (const [args, exitCode, message] of [
		[['nope'], 2, /There is no command "nope"/],
		[['build', '--nope'], 2, /--nope/],
		[['build', '--continue'], 2, /--continue/],
		[['build'], 2, /--run is required/],
		[['collect', '7', 'demo', '--without', 'performance,'], 2, /"demo" stands alone.*--without performance,demo/s],
		[['audit', 'x', '--run', saved.dir], 2, /"x" stands alone/],
		[['build', '--run', saved.dir], 2, /Write .*data\.json first/],
		[['forms'], 2, /--run is required/],
		[['forms', '--run', saved.dir], 2, /Write .*data\.json first/],
		[['collect', '7', '--with', 'video'], 2, /The artifacts are visual-diff, code-tour, /],
		[['setup'], 5, /Ask the user whether to download/],
		[['prepare', '--run', saved.dir], 5, /Ask the user whether to run code by robin/],
		[['audit'], 2, /--run is required/],
		[['audit', '--run', saved.dir], 2, /No page waits for an audit/],
		[['publish', '--run', saved.dir, '--yes'], 2, /Nothing is ready/],
	]) {
		it(`exits with ${exitCode} for ${args[0]} ${args
			.slice(1)
			.filter((arg) => arg.startsWith('--'))
			.join(' ')}`, async () => {
			const { status, stdout, stderr } = await cliApart(apart, args);

			assert.equal(status, exitCode);
			assert.equal(stdout, '');
			assert.match(stderr, message);
			assert.ok(!stderr.includes('    at '), 'a mistake by the caller has no stack trace');
		});
	}

	it('remembers that the user agreed to run the code', async () => {
		const { dir } = createRun({ ...loadRun(saved.dir) });
		// Without `gh` on the path, neither process can download a commit.
		const prepare = (...rest) =>
			runProcess(process.execPath, [CLI, 'prepare', '--run', dir, ...rest], {
				env: { PATH: '', CREATE_PR_ARTIFACTS_CACHE: apart },
			});

		try {
			const agreed = await prepare('--trust-code');

			assert.equal(agreed.status, 0);
			assert.match(agreed.stdout, /Preparing both commits in the background/);
			assert.equal(loadRun(dir).trusted, true);
			// This waits for the process in the background as well.
			assert.match((await prepare()).stdout, /^base: failed, .*\nhead: failed, /);
		} finally {
			rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
		}
	});

	it(
		'says why a commit could not be prepared, and nothing about a real person',
		{ skip: WITHOUT_SCRIPTS },
		async () => {
			const { dir } = createRun({ ...loadRun(saved.dir), trusted: true });

			try {
				const { stdout } = await cliWith(
					'*) echo "no order of 555-234-5678" >&2; exit 1 ;;',
					['prepare', '--run', dir],
					{
						CREATE_PR_ARTIFACTS_CACHE: apart,
					},
				);

				assert.match(stdout, /^base: failed, .*no order of \[a phone number, left out\]/);
				assert.doesNotMatch(stdout, /234-5678/);
			} finally {
				rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
			}
		},
	);

	it('says what GitHub refused', { skip: WITHOUT_SCRIPTS }, async () => {
		const { status, stderr, timedOut } = await collectWith('*) echo refused >&2; exit 1 ;;');

		assert.equal(timedOut, false);
		assert.equal(status, 1);
		assert.match(stderr, /Could not read .*: refused/);
	});

	it('exits after it opened the browser to check it', { skip: WITHOUT_SCRIPTS }, async () => {
		const { status, stdout, timedOut } = await collectWith(ANSWERS);

		assert.equal(timedOut, false);
		assert.equal(status, 0);
		assert.match(stdout, /- visual-diff: could apply/);
		assert.ok(!stdout.includes('browser is not installed'), 'run `create-pr-artifacts.mjs setup --yes` first');

		const [, dir] = /Run folder: (.+)/.exec(stdout);

		rmSync(dir, { recursive: true, force: true });
	});

	it(
		'remembers a request to publish, and asks github.com whatever host is set',
		{ skip: WITHOUT_SCRIPTS },
		async () => {
			const asked = ['collect', '7', '--repo', 'o/r', '--publish'];
			const refuseOthers = `*) [ "$GH_HOST" = github.com ] || { echo "asked $GH_HOST" >&2; exit 1; }; case "$*" in ${ANSWERS} esac ;;`;
			const { status, stdout, stderr } = await cliWith(refuseOthers, asked, { GH_HOST: 'git.example' });

			assert.equal(status, 0, stderr);
			assert.match(stdout, /Publishing: the user asked for it/);

			const [, dir] = /Run folder: (.+)/.exec(stdout);

			assert.equal(loadRun(dir).publish, true);
			rmSync(dir, { recursive: true, force: true });
		},
	);

	it('prints the forms once the data says what changes, and names every mistake before that', async () => {
		writeFileSync(join(saved.dir, 'data.json'), '{"change":{}}');

		const refused = await cli('forms', '--run', saved.dir);

		writeFileSync(join(saved.dir, 'data.json'), JSON.stringify(DATA));

		const { status, stdout } = await cli('forms', '--run', saved.dir);

		assert.equal(refused.status, 4);
		assert.match(refused.stderr, /- change\.purpose, change\.usedBy, .*: needs text\n- change\.about, /);
		assert.equal(status, 0);
		assert.match(stdout, /^Behaviours to show:\n- menu: /);
	});

	it('builds from a run folder and saves the results', async () => {
		writeFileSync(join(saved.dir, 'data.json'), JSON.stringify({ ...DATA, demo: { skip: 'Nothing moves.' } }));

		const cache = mkdtempSync(join(tmpdir(), 'cache-'));

		try {
			const { status, stdout } = await cliApart(cache, ['build', '--run', saved.dir]);

			assert.equal(status, 0);
			assert.match(stdout, /Skipped, as the data says:\n- demo: Nothing moves\./);
			assert.match(stdout, /Memory: .*GB was free when it ended\./);
			assert.equal(loadRun(saved.dir).results.demo.status, 'skipped');
		} finally {
			rmSync(cache, { recursive: true, force: true });
		}
	});

	it('ends with exit code 9 until the audit of the drafts is done', { skip: WITHOUT_SCRIPTS }, async () => {
		const run = newRun();
		const { madeWith, change, sources, 'code-tour': tour } = PAGES;
		const step = (name) => cliWith('*trees*) ;;', [name, '--run', run.dir], { CREATE_PR_ARTIFACTS_CACHE: apart });

		writeFileSync(join(run.dir, 'data.json'), JSON.stringify({ madeWith, change, sources, 'code-tour': tour }));

		try {
			const built = await step('build');

			assert.equal(built.status, 9, built.stderr);
			assert.match(built.stdout, /^Drafts \(1\), which nobody may see before their audit/);

			const early = await step('audit');

			assert.equal(early.status, 9);
			assert.match(early.stderr, /Answer .*audit\.md first/);
			assert.equal((await step('publish')).status, 2);

			const questions = readFileSync(join(run.dir, 'audit.md'), 'utf8');
			const [, id] = /"audit": "(\w+)"/.exec(questions);
			const pieces = questions.split(/^\*\*(?=E\d)/m).slice(1);
			const labels = pieces
				.filter((piece) => /invoices/.test(piece.split(/^### /m)[0]))
				.map((piece) => piece.split('**')[0]);
			const isWrong = (number) => {
				const [, named] = /^Evidence: (.*)$/m.exec(questions.split(/^### /m)[number]);

				return named.split(', ').some((label) => labels.includes(label));
			};
			const count = questions.split(/^### /m).length - 1;
			const numbers = Array.from({ length: count }, (_, index) => index + 1);
			const answers = numbers.map((number) => [number, isWrong(number) ? 'no: that sends invoices' : 'yes']);

			writeFileSync(
				join(run.dir, 'audit.json'),
				JSON.stringify({ audit: id, by: 'unknown', context: 'same', answers: Object.fromEntries(answers) }),
			);

			const done = await step('audit');

			assert.equal(done.status, 0, done.stderr);
			assert.match(done.stdout, /Ready \(1\):\n- code-tour: /);
		} finally {
			rmSync(run.dir, { recursive: true, force: true });
		}
	});

	it('refuses a second build, names the first, and still runs inside that one', async () => {
		writeFileSync(join(saved.dir, 'data.json'), JSON.stringify({ ...DATA, demo: { skip: 'Nothing moves.' } }));

		const cache = mkdtempSync(join(tmpdir(), 'cache-'));
		const build = ['build', '--run', saved.dir];

		mkdirSync(join(cache, 'running'));

		const release = await lock(join(cache, 'running', 'heavy.lock'), {
			about: { name: 'build', about: 'o/other#3', dir: '/runs/other' },
		});

		try {
			const refused = await cliApart(cache, build);

			assert.equal(refused.status, 7);
			assert.match(
				refused.stderr,
				/Another build is running, of o\/other#3 \(process \d+, run folder \/runs\/other\)/,
			);

			const inside = await cliApart(cache, build, { CREATE_PR_ARTIFACTS_WITHIN: String(process.pid) });

			assert.equal(inside.status, 0, inside.stderr);
		} finally {
			release();
			rmSync(cache, { recursive: true, force: true });
		}
	});

	it('waits for commits that are being prepared', async () => {
		writeFileSync(join(saved.dir, 'data.json'), JSON.stringify({ ...DATA, demo: { skip: 'Nothing moves.' } }));

		const cache = mkdtempSync(join(tmpdir(), 'cache-'));

		mkdirSync(join(cache, 'running'));

		const release = await lock(join(cache, 'running', 'heavy.lock'), {
			about: { name: 'prepare', about: 'o/r#7', dir: saved.dir },
		});
		const timer = setTimeout(release, 1500);

		try {
			const { status, stderr } = await cliApart(cache, ['build', '--run', saved.dir]);

			assert.equal(status, 0, stderr);
			assert.match(stderr, /Waiting until the prepare of o\/r#7 \(process \d+\) ends/);
		} finally {
			clearTimeout(timer);
			rmSync(cache, { recursive: true, force: true });
		}
	});
});
