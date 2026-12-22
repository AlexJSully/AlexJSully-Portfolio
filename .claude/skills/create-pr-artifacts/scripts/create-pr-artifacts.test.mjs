import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { run as runProcess } from './lib/core/processes.mjs';
import { createRun, loadRun } from './lib/core/run-state.mjs';

const CLI = resolve(import.meta.dirname, 'create-pr-artifacts.mjs');
const cli = (...args) => runProcess(process.execPath, [CLI, ...args]);

const saved = createRun({
	repo: 'o/r',
	number: 7,
	author: 'robin',
	trusted: false,
	results: {},
	verdicts: {},
	files: [],
	app: null,
	baseSha: 'a',
	headSha: 'b',
});

after(() => rmSync(saved.dir, { recursive: true, force: true }));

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
		[['collect', '7', '--with', 'video'], 2, /The artifacts are visual-diff, code-tour, /],
		[['setup'], 5, /Ask the user whether to download/],
		[['prepare', '--run', saved.dir], 5, /Ask the user whether to run code by robin/],
		[['publish', '--run', saved.dir, '--yes'], 2, /Nothing is ready/],
	]) {
		it(`exits with ${exitCode} for ${args[0]} ${args
			.slice(1)
			.filter((arg) => arg.startsWith('--'))
			.join(' ')}`, async () => {
			const { status, stdout, stderr } = await cli(...args);

			assert.equal(status, exitCode);
			assert.equal(stdout, '');
			assert.match(stderr, message);
			assert.ok(!stderr.includes('    at '), 'a mistake by the caller has no stack trace');
		});
	}

	it('exits when GitHub refuses, leaving no browser open', { skip: process.platform === 'win32' }, async () => {
		const bin = mkdtempSync(join(tmpdir(), 'gh-'));

		writeFileSync(
			join(bin, 'gh'),
			'#!/bin/sh\ncase "$1" in auth) ;; extension) echo github/gh-pr-artifact ;; *) echo refused >&2; exit 1 ;; esac\n',
			{ mode: 0o755 },
		);

		try {
			const { status, stderr, timedOut } = await runProcess(
				process.execPath,
				[CLI, 'collect', '7', '--repo', 'o/r'],
				{ env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` }, timeoutMs: 30_000 },
			);

			assert.equal(timedOut, false);
			assert.equal(status, 1);
			assert.match(stderr, /Could not read .*: refused/);
		} finally {
			rmSync(bin, { recursive: true, force: true });
		}
	});

	it('builds from a run folder and saves the results', async () => {
		writeFileSync(
			join(saved.dir, 'data.json'),
			JSON.stringify({ madeWith: { model: 'unknown' }, demo: { skip: 'Nothing moves.' } }),
		);

		const { status, stdout } = await cli('build', '--run', saved.dir);

		assert.equal(status, 0);
		assert.match(stdout, /Skipped, as the data says:\n- demo: Nothing moves\./);
		assert.equal(loadRun(saved.dir).results.demo.status, 'skipped');
	});
});
