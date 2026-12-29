import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { lock } from './lib/core/lock.mjs';
import { run as runProcess } from './lib/core/processes.mjs';
import { createRun, loadRun } from './lib/core/run-state.mjs';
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

/** Runs `collect` with a `gh` that is signed in and answers with these cases of a shell script. */
async function collectWith(cases) {
	const bin = mkdtempSync(join(tmpdir(), 'gh-'));

	writeFileSync(
		join(bin, 'gh'),
		`#!/bin/sh\ncase "$*" in auth*) ;; extension*) echo github/gh-pr-artifact ;; ${cases} esac\n`,
		{ mode: 0o755 },
	);

	try {
		return await runProcess(process.execPath, [CLI, 'collect', '7', '--repo', 'o/r'], {
			env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
			timeoutMs: 30_000,
		});
	} finally {
		rmSync(bin, { recursive: true, force: true });
	}
}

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
		assert.match(stdout, /Exit codes\n {2}0 {2}done[\s\S]*6 {2}the pull request has a new commit/);
	});

	for (const [args, exitCode, message] of [
		[['nope'], 2, /There is no command "nope"/],
		[['build', '--nope'], 2, /--nope/],
		[['build'], 2, /--run is required/],
		[['build', '--run', saved.dir], 2, /Write .*data\.json first/],
		[['forms'], 2, /--run is required/],
		[['forms', '--run', saved.dir], 2, /Write .*data\.json first/],
		[['collect', '7', '--with', 'video'], 2, /The artifacts are visual-diff, code-tour, /],
		[['setup'], 5, /Ask the user whether to download/],
		[['prepare', '--run', saved.dir], 5, /Ask the user whether to run code by robin/],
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

	it('says what GitHub refused', { skip: WITHOUT_SCRIPTS }, async () => {
		const { status, stderr, timedOut } = await collectWith('*) echo refused >&2; exit 1 ;;');

		assert.equal(timedOut, false);
		assert.equal(status, 1);
		assert.match(stderr, /Could not read .*: refused/);
	});

	it('exits after it opened the browser to check it', { skip: WITHOUT_SCRIPTS }, async () => {
		const view = {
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
		};
		const files = [[{ filename: 'a.html', status: 'modified', additions: 1, deletions: 0, patch: '+a' }]];
		const { status, stdout, timedOut } = await collectWith(
			`*"pr view"*) echo '${JSON.stringify(view)}' ;; *"/files?"*) echo '${JSON.stringify(files)}' ;;
			*"api user"*) echo sam ;; *"repo view"*) echo '{"viewerPermission":"READ"}' ;; *compare*) echo a ;; *trees*) echo a.html ;;`,
		);

		assert.equal(timedOut, false);
		assert.equal(status, 0);
		assert.match(stdout, /- visual-diff: could apply/);
		assert.ok(!stdout.includes('browser is not installed'), 'run `create-pr-artifacts.mjs setup --yes` first');

		const [, dir] = /Run folder: (.+)/.exec(stdout);

		rmSync(dir, { recursive: true, force: true });
	});

	it('prints the forms once the data says what changes, and names every mistake before that', async () => {
		writeFileSync(join(saved.dir, 'data.json'), '{"change":{}}');

		const refused = await cli('forms', '--run', saved.dir);

		writeFileSync(join(saved.dir, 'data.json'), JSON.stringify(DATA));

		const { status, stdout } = await cli('forms', '--run', saved.dir);

		assert.equal(refused.status, 4);
		assert.match(refused.stderr, /change\.purpose: needs text\n- change\.usedBy: needs text/);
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
			assert.match(stdout, /Memory: .*GB is free now\./);
			assert.equal(loadRun(saved.dir).results.demo.status, 'skipped');
		} finally {
			rmSync(cache, { recursive: true, force: true });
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
