import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { EXIT } from '../cli-error.mjs';
import { describeMemory, doAlone, insideThis, preparing, workFolder } from './heavy-work.mjs';

const GB = 2 ** 30;
const RUN = { repo: 'example/shop', number: 7, dir: '/runs/shop-7' };
const OTHER = { repo: 'example/maps', number: 9, dir: '/runs/maps-9' };

const CODE = `
	import { doAlone } from ${JSON.stringify(new URL('./heavy-work.mjs', import.meta.url).href)};
	const work = async () => {
		console.log('started');
		for await (const _ of process.stdin);
	};
	await doAlone('build', ${JSON.stringify(RUN)}, work, () => {});`;

/** Starts a build in another process, which goes on until `end` is called. */
async function buildElsewhere() {
	const child = spawn(process.execPath, ['--input-type=module', '-e', CODE], { stdio: ['pipe', 'pipe', 'inherit'] });
	const closed = once(child, 'close');

	await once(child.stdout, 'data');

	return {
		pid: child.pid,
		async end() {
			child.stdin.end();
			assert.deepEqual(await closed, [0, null]);
		},
	};
}

describe('doAlone', () => {
	const before = { ...process.env };
	const lines = [];
	const report = (line) => lines.push(line);

	beforeEach(() => {
		lines.length = 0;
		process.env.CREATE_PR_ARTIFACTS_CACHE = mkdtempSync(join(tmpdir(), 'heavy-'));
	});

	afterEach(() => {
		rmSync(process.env.CREATE_PR_ARTIFACTS_CACHE, { recursive: true, force: true });

		for (const name of ['CREATE_PR_ARTIFACTS_CACHE', ...Object.keys(insideThis())]) {
			if (before[name] === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = before[name];
			}
		}
	});

	it('returns what the work returned, and the memory that it used', async () => {
		const { result, memory } = await doAlone('build', RUN, async () => 'done', report);

		assert.equal(result, 'done');
		assert.ok(memory.available > 0);
		assert.deepEqual(lines, []);
	});

	it('refuses a second build while one runs, names the first, and allows one afterwards', async () => {
		const first = await buildElsewhere();

		await assert.rejects(
			doAlone('build', OTHER, () => assert.fail('must not start'), report),
			({ message, exitCode }) =>
				exitCode === EXIT.busy &&
				message.startsWith(
					`Another build is running, of example/shop#7 (process ${first.pid}, run folder /runs/shop-7)`,
				),
		);
		await first.end();
		assert.equal((await doAlone('build', OTHER, async () => 2, report)).result, 2);
	});

	it('lets the background work wait for a build, and says so once', async () => {
		const first = await buildElsewhere();
		const waiting = doAlone('prepare', OTHER, async () => 'prepared', report);

		while (lines.length === 0) {
			await new Promise((done) => setTimeout(done, 20));
		}

		await first.end();
		assert.equal((await waiting).result, 'prepared');
		assert.deepEqual(lines, [`Waiting until the build of example/shop#7 (process ${first.pid}) ends...`]);
	});

	it('lets a build go on that the running one started, as a demo of this skill does', async () => {
		const first = await buildElsewhere();
		const [name] = Object.keys(insideThis());

		process.env[name] = String(first.pid);
		assert.equal((await doAlone('build', OTHER, async () => 'inner', report)).result, 'inner');
		await first.end();
	});

	it('gives way to the next build when the work fails', async () => {
		await assert.rejects(
			doAlone('build', RUN, () => Promise.reject(new Error('broken')), report),
			/broken/,
		);
		assert.equal((await doAlone('build', RUN, async () => 1, report)).result, 1);
	});
});

describe('describeMemory', () => {
	it('gives the most that was used and what is free, and leaves out what could not be measured', () => {
		assert.equal(
			describeMemory({ peak: 1.5 * GB, available: 6 * GB }),
			'Memory: this build used about 1.5 GB at most, and 6.0 GB was free when it ended.',
		);
		assert.equal(
			describeMemory({ peak: null, available: 6 * GB }),
			'Memory: 6.0 GB was free when the build ended.',
		);
	});
});

describe('preparing', () => {
	it('names the pull request, so that a later command finds the work of the same one', () => {
		assert.deepEqual(preparing(RUN), { name: 'prepare', about: 'example/shop#7' });
	});
});

describe('workFolder', () => {
	it('is in the cache folder that the environment names', () => {
		assert.equal(workFolder({ CREATE_PR_ARTIFACTS_CACHE: '/cache' }), join('/cache', 'running'));
	});
});
