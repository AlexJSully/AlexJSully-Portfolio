// Reads which processes run, so that one is told apart from a later one that got the same id.
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';

/** Makes `ps` print times that are read the same way on every computer. */
const ENV = { ...process.env, LC_ALL: 'C', TZ: 'UTC' };

/** The farthest apart that two readings of one start can be. `ps` prints whole seconds. */
const SAME_START_MS = 5000;

/**
 * A process, told apart from every other one by when it started.
 *
 * @typedef {{ pid: number, startedAt: number }} Identity
 */

/** This process. */
export const SELF = Object.freeze({ pid: process.pid, startedAt: Math.round(Date.now() - process.uptime() * 1000) });

/** Returns whether any process has an id now. */
function isTaken(pid) {
	try {
		process.kill(pid, 0);

		return true;
	} catch (error) {
		return error.code === 'EPERM';
	}
}

/** Returns when the process with an id started, or `null` where `ps` cannot tell. Windows has no `ps`. */
function startOf(pid) {
	const { stdout } = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { env: ENV, encoding: 'utf8' });
	const started = Date.parse(`${stdout?.trim()} UTC`);

	return Number.isNaN(started) ? null : started;
}

/**
 * Returns whether a process is certainly still the one that was recorded, which has to hold before it is stopped.
 *
 * @param {Identity} recorded The process.
 */
export function isProven({ pid, startedAt }) {
	const started = isTaken(pid) ? startOf(pid) : null;

	return started !== null && Math.abs(started - startedAt) <= SAME_START_MS;
}

/**
 * Returns whether a recorded process can still run. Where its start cannot be read, any process with its id counts.
 *
 * @param {Identity} recorded The process.
 */
export function isAlive({ pid, startedAt }) {
	// The ids of a container start over, so an earlier process can have had the id of this one.
	if (pid === SELF.pid) {
		return startedAt === SELF.startedAt;
	}

	if (!isTaken(pid)) {
		return false;
	}

	const started = startOf(pid);

	return started === null ? isTaken(pid) : Math.abs(started - startedAt) <= SAME_START_MS;
}

/**
 * Adds up the memory of a process and of everything it started. What several processes share counts for each of them.
 *
 * @param {number} pid The process.
 * @returns {Promise<number | null>} Bytes, or `null` where there is no `ps`, or one that cannot tell, such as that of Alpine Linux.
 */
export async function memoryOf(pid) {
	let printed;

	try {
		printed = await promisify(execFile)('ps', ['-A', '-o', 'pid=,ppid=,rss='], { env: ENV });
	} catch (error) {
		// A number is the exit code of a `ps` that does not know these options.
		if (error.code === 'ENOENT' || typeof error.code === 'number') {
			return null;
		}

		throw error;
	}

	const rows = printed.stdout
		.trim()
		.split('\n')
		.map((line) => line.trim().split(/\s+/).map(Number));

	if (!rows.flat().every(Number.isFinite)) {
		return null;
	}

	const startedBy = Map.groupBy(rows, ([, parent]) => parent);
	const own = rows.filter(([id]) => id === pid);

	for (const [id] of own) {
		own.push(...(startedBy.get(id) ?? []));
	}

	return own.reduce((sum, [, , kilobytes]) => sum + kilobytes * 1024, 0);
}
