import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

/** Returns what some code says in a process that finds only one program, a `ps` with a synthetic body, or none. */
function readWithout(code, ps) {
	const folder = mkdtempSync(join(tmpdir(), 'process-table-'));

	try {
		if (ps) {
			writeFileSync(join(folder, 'ps'), `#!/bin/sh\n${ps}\n`, { mode: 0o755 });
		}

		const { stdout, stderr } = spawnSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				`import { SELF, isAlive, memoryOf } from ${JSON.stringify(import.meta.resolve('./process-table.mjs'))};
				console.log(JSON.stringify(await (async () => { ${code} })()));`,
			],
			{ env: { PATH: folder }, encoding: 'utf8' },
		);

		assert.equal(stderr, '');

		return JSON.parse(stdout);
	} finally {
		rmSync(folder, { recursive: true });
	}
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

	it('tell this process from an earlier one with its id where no program lists processes', () => {
		assert.deepEqual(readWithout('return [isAlive(SELF), isAlive({ ...SELF, startedAt: 1 })]'), [true, false]);
	});
});

describe('memoryOf', () => {
	it('is unknown where `ps` is missing, refuses, or prints no numbers', { skip: WITHOUT_PS }, () => {
		const answers = [undefined, 'exit 1', 'echo "PID PPID RSS"; echo "1 0 1.2m"'].map((ps) =>
			readWithout('return [await memoryOf(1)]', ps),
		);

		assert.deepEqual(answers, [[null], [null], [null]]);
	});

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
