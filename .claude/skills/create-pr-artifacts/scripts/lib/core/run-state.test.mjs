import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { cacheDir, clock, createRun, loadRun, resumeClock, saveRun, stopClock } from './run-state.mjs';

const MINUTE = 60_000;

describe('cacheDir', () => {
	it('follows each system convention', () => {
		assert.equal(cacheDir({}, 'darwin'), join(homedir(), 'Library', 'Caches', 'create-pr-artifacts'));
		assert.equal(cacheDir({}, 'linux'), join(homedir(), '.cache', 'create-pr-artifacts'));
		assert.equal(cacheDir({ XDG_CACHE_HOME: '/xdg' }, 'linux'), join('/xdg', 'create-pr-artifacts'));
		assert.equal(cacheDir({ LOCALAPPDATA: '/local' }, 'win32'), join('/local', 'create-pr-artifacts'));
	});
});

describe('a run', () => {
	it('is read back as it was saved, from a folder of its own', () => {
		const run = createRun({ repo: 'octo/app', number: 7 });

		try {
			run.note = 'saved';
			saveRun(run);

			assert.deepEqual(loadRun(run.dir), run);
			assert.ok(existsSync(join(run.dir, 'out')));
		} finally {
			rmSync(run.dir, { recursive: true });
		}
	});

	it('refuses a missing or unrelated folder', () => {
		assert.throws(() => loadRun(undefined), /--run is required/);
		assert.throws(() => loadRun('/no/such/run'), /is not a run folder/);
	});
});

describe('the clock', () => {
	it('closes optional work after 5 minutes, and nothing else however long it takes', () => {
		const run = { workedMs: 0, lastActiveAt: 0 };

		assert.deepEqual(clock(run, 4 * MINUTE), { ms: 4 * MINUTE, optionalWork: true });
		assert.deepEqual(clock(run, 5 * MINUTE), { ms: 5 * MINUTE, optionalWork: false });
		assert.deepEqual(clock(run, 60 * MINUTE), { ms: 60 * MINUTE, optionalWork: false });
	});

	it('counts at most two minutes between commands', () => {
		const run = { workedMs: 0, lastActiveAt: 0 };

		resumeClock(run, 60 * MINUTE);

		assert.equal(clock(run, 60 * MINUTE).ms, 2 * MINUTE);
	});

	it('counts all of a long command', () => {
		const run = { workedMs: MINUTE, lastActiveAt: 0 };

		stopClock(run, 6 * MINUTE);

		assert.equal(clock(run, 6 * MINUTE).ms, 7 * MINUTE);
	});
});
