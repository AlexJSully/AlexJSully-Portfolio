import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { recordWork, stopEarlier, stopLeftovers } from './leftovers.mjs';
import { SELF, isAlive } from './process-table.mjs';
import { start } from './processes.mjs';

const WITHOUT_GROUPS = process.platform === 'win32' && 'Windows has no process groups and no `ps`';
const WORK = { name: 'prepare', about: 'o/r#7' };

let folder;

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), 'leftovers-'));
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** Starts another process that records its work and starts a server, and returns both processes. */
async function startWork(work = WORK) {
	const script = `
		import { recordWork } from ${JSON.stringify(import.meta.resolve('./leftovers.mjs'))};
		import { start } from ${JSON.stringify(import.meta.resolve('./processes.mjs'))};
		recordWork(${JSON.stringify(folder)}, ${JSON.stringify(work)});
		start('exec sleep 60', { cwd: '/', env: process.env });
		console.log('ready');`;
	const startedAt = Date.now();
	const owner = spawn(process.execPath, ['--input-type=module', '-e', script], {
		detached: true,
		stdio: ['ignore', 'pipe', 'inherit'],
	});

	await once(owner.stdout, 'data');

	const name = readdirSync(folder).find((file) => file.startsWith(`${owner.pid}-`));
	const { children } = JSON.parse(readFileSync(join(folder, name), 'utf8'));

	assert.equal(children.length, 1);

	return { owner, identity: { pid: owner.pid, startedAt }, server: children[0] };
}

describe('recordWork', () => {
	it('records each process while it runs, and removes the record at the end', async () => {
		const forget = recordWork(folder, WORK);
		const [name] = readdirSync(folder);
		const read = () => JSON.parse(readFileSync(join(folder, name), 'utf8'));

		assert.deepEqual(read(), { ...WORK, ...SELF, children: [] });

		const server = start(`"${process.execPath}" -e "setInterval(() => {}, 1000)"`, {
			cwd: tmpdir(),
			env: process.env,
		});

		assert.equal(read().children.length, 1);
		await server.stop();
		assert.deepEqual(read().children, []);
		forget();
		assert.deepEqual(readdirSync(folder), []);
	});
});

describe('stopLeftovers', () => {
	it(
		'stops what a killed command left running, and nothing of one that still runs',
		{ skip: WITHOUT_GROUPS },
		async () => {
			const killed = await startWork();
			const running = await startWork();

			try {
				killed.owner.kill('SIGKILL');
				await once(killed.owner, 'exit');
				assert.equal(isAlive(killed.server), true, 'a killed command cannot stop its server');

				assert.deepEqual(await stopLeftovers(folder), { stopped: 1, unsure: [] });
				assert.equal(isAlive(killed.server), false);
				assert.equal(isAlive(running.server), true);
				assert.equal(readdirSync(folder).length, 1);
			} finally {
				process.kill(-running.server.pid, 'SIGKILL');
				running.owner.kill('SIGKILL');
			}
		},
	);

	it('leaves alone a process that got the id of one that was recorded', { skip: WITHOUT_GROUPS }, async () => {
		const other = spawn('sleep', ['60'], { detached: true });
		const file = join(folder, '1-1.json');

		try {
			writeFileSync(
				file,
				JSON.stringify({ ...WORK, pid: 1, startedAt: 1, children: [{ pid: other.pid, startedAt: 1 }] }),
			);

			assert.deepEqual(await stopLeftovers(folder), { stopped: 0, unsure: [] });
			assert.equal(isAlive({ pid: other.pid, startedAt: Date.now() }), true);
			assert.equal(existsSync(file), false);
		} finally {
			other.kill();
		}
	});

	it(
		'counts a process that it stopped only once, also while nobody has cleaned up after it',
		{ skip: WITHOUT_GROUPS },
		async () => {
			// This parent never asks how its child ended, as the first process of some containers does not.
			const parent = spawn('sh', ['-c', 'set -m; sleep 60 & echo $!; exec sleep 60'], {
				detached: true,
				stdio: ['ignore', 'pipe', 'inherit'],
			});
			const file = join(folder, '1-1.json');

			try {
				const [printed] = await once(parent.stdout, 'data');
				const child = { pid: Number(printed), startedAt: Date.now() };

				writeFileSync(file, JSON.stringify({ ...WORK, pid: 2 ** 30, startedAt: 1, children: [child] }));

				assert.deepEqual(await stopLeftovers(folder), { stopped: 1, unsure: [] });
				assert.equal(isAlive(child), true);
				assert.equal(existsSync(file), false);
			} finally {
				parent.kill();
			}
		},
	);

	it('names what it cannot tell apart, and keeps its record', { skip: WITHOUT_GROUPS }, async () => {
		const other = spawn('sleep', ['60'], { detached: true });
		const file = join(folder, '1-1.json');
		const programs = mkdtempSync(join(tmpdir(), 'programs-'));
		const script = `
			import { stopLeftovers } from ${JSON.stringify(import.meta.resolve('./leftovers.mjs'))};
			console.log(JSON.stringify(await stopLeftovers(${JSON.stringify(folder)})));`;

		try {
			// The `ps` of some systems does not tell when a process started.
			writeFileSync(join(programs, 'ps'), '#!/bin/sh\n', { mode: 0o755 });
			writeFileSync(
				file,
				JSON.stringify({
					...WORK,
					pid: 2 ** 30,
					startedAt: 1,
					children: [{ pid: other.pid, startedAt: Date.now() }],
				}),
			);

			const { stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
				env: { ...process.env, PATH: programs },
				encoding: 'utf8',
			});

			assert.equal(stderr, '');
			assert.deepEqual(JSON.parse(stdout), { stopped: 0, unsure: [other.pid] });
			assert.equal(isAlive({ pid: other.pid, startedAt: Date.now() }), true);
			assert.equal(existsSync(file), true);
		} finally {
			other.kill();
			rmSync(programs, { recursive: true, force: true });
		}
	});

	it('names a damaged record, because what it recorded can still run', async () => {
		const file = join(folder, '1-1.json');

		writeFileSync(file, '');
		await assert.rejects(stopLeftovers(folder), ({ message }) => message.startsWith(`${file} is damaged`));
		assert.equal(existsSync(file), true);
	});

	it('passes over a record that its owner is writing', async () => {
		writeFileSync(join(folder, '1-1.json.new'), '{"pid"');

		assert.deepEqual(await stopLeftovers(folder), { stopped: 0, unsure: [] });
	});
});

describe('stopEarlier', () => {
	it('stops the same work for the same pull request, with what it started', { skip: WITHOUT_GROUPS }, async () => {
		const same = await startWork();
		const other = await startWork({ ...WORK, about: 'o/r#8' });

		try {
			assert.equal(await stopEarlier(folder, WORK), 1);
			assert.deepEqual([isAlive(same.identity), isAlive(same.server)], [false, false]);
			assert.deepEqual([isAlive(other.identity), isAlive(other.server)], [true, true]);
		} finally {
			process.kill(-other.server.pid, 'SIGKILL');
			other.owner.kill('SIGKILL');
		}
	});
});
