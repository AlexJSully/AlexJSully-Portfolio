import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, it } from 'node:test';
import { SELF, isAlive, isProven, memoryOf } from './process-table.mjs';

const WITHOUT_PS = process.platform === 'win32' && 'Windows has no `ps`';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Returns the identity of a process that has already ended. */
async function ended() {
	const startedAt = Date.now();
	const child = spawn(process.execPath, ['-e', '']);

	await once(child, 'exit');

	return { pid: child.pid, startedAt };
}

describe('isAlive and isProven', () => {
	it('recognize a process that runs, and one that has ended', { skip: WITHOUT_PS }, async () => {
		const gone = await ended();

		assert.deepEqual([isAlive(SELF), isProven(SELF)], [true, true]);
		assert.deepEqual([isAlive(gone), isProven(gone)], [false, false]);
	});

	it('do not take a later process for an earlier one with the same id', { skip: WITHOUT_PS }, () => {
		const earlier = { ...SELF, startedAt: SELF.startedAt - DAY_MS };

		assert.deepEqual([isAlive(earlier), isProven(earlier)], [false, false]);
	});
});

describe('memoryOf', () => {
	it('counts a process with what it started', { skip: WITHOUT_PS }, async () => {
		const alone = await memoryOf(SELF.pid);
		const child = spawn(process.execPath, [
			'-e',
			'const held = Buffer.alloc(150 * 2 ** 20, 7); console.log(held.length); setInterval(() => {}, 1000)',
		]);

		try {
			await once(child.stdout, 'data');

			const together = await memoryOf(SELF.pid);

			assert.ok(together - alone > 140 * 2 ** 20, `${alone} and ${together} bytes`);
		} finally {
			child.kill();
		}
	});
});
