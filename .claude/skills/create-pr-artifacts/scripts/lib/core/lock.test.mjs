import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { holderOf, lock } from './lock.mjs';
import { SELF } from './process-table.mjs';

const WITHOUT_PS = process.platform === 'win32' && 'Windows has no `ps`';

let dir;
let path;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'lock-'));
	path = join(dir, 'heavy.lock');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('lock', () => {
	it('lets one caller in at a time, and leaves nothing behind', async () => {
		const seen = [];
		const enter = async (name) => {
			const release = await lock(path);

			seen.push(`${name} in`);
			await new Promise((done) => setTimeout(done, 20));
			seen.push(`${name} out`);
			release();
		};

		await Promise.all([enter('a'), enter('b')]);

		assert.deepEqual(
			seen.map((entry) => entry.split(' ')[1]),
			['in', 'out', 'in', 'out'],
		);
		assert.deepEqual(readdirSync(dir), []);
	});

	it('says who holds it, and gives up when the caller does', async () => {
		const release = await lock(path, { about: { name: 'build' } });

		assert.deepEqual(holderOf(path), { name: 'build', ...SELF });
		await assert.rejects(
			lock(path, {
				onHeld: ({ name }) => {
					throw new Error(`held by ${name}`);
				},
			}),
			/held by build/,
		);

		release();
		assert.equal(holderOf(path), null);
		assert.deepEqual(readdirSync(dir), []);
	});

	it('takes over from a process that died, also when its id was given to another', { skip: WITHOUT_PS }, async () => {
		writeFileSync(`${path}.0`, JSON.stringify({ pid: SELF.pid, startedAt: SELF.startedAt - 60_000 }));

		assert.equal(holderOf(path), null);

		const release = await lock(path, { onHeld: () => assert.fail('nobody holds it') });

		assert.equal(holderOf(path).pid, SELF.pid);
		release();
	});
});
