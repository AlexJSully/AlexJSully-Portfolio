// Watches how much memory is left on this computer while heavy work runs, and stops that work before it runs out.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { totalmem } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { CliError, EXIT } from '../cli-error.mjs';
import { SELF, memoryOf } from './process-table.mjs';

const GB = 2 ** 30;

/** The most memory that has to be free before heavy work starts. A page of a large application and its server fill this. */
const MOST_NEEDED = 2 * GB;

/** How often memory is read. */
const EVERY_MS = 1000;

/** How many readings in a row may fail. A computer that is out of memory cannot start the programs that read it. */
const MOST_FAILED = 3;

/** What macOS calls its pressure level once it is about to stop programs. */
const CRITICAL_PRESSURE = 4;

/**
 * What a reading says about this computer.
 *
 * @typedef {object} Reading
 * @property {number} available Bytes that programs can still use.
 * @property {number} total Bytes that there are.
 * @property {boolean} isCritical Whether the system itself reports that memory runs out.
 */

/**
 * Watches memory during heavy work.
 *
 * @typedef {object} MemoryWatch
 * @property {() => void} require Throws a `CliError` when there is too little memory to start something heavy.
 * @property {() => boolean} hasPlenty Whether two heavy things may run at the same time.
 * @property {() => string | null} reason Why the work was stopped, or `null` while it may go on.
 * @property {(stop: () => unknown) => void} onLow Adds something to stop when memory runs low.
 */

/** Stands in for a watch where nothing is watched. */
export const UNWATCHED = Object.freeze({
	require: () => {},
	hasPlenty: () => true,
	reason: () => null,
	onLow: () => {},
});

/** Returns whether macOS reports critical memory pressure. Its count of available memory includes what is still in use. */
async function isPressureCritical() {
	if (process.platform !== 'darwin') {
		return false;
	}

	const { stdout } = await promisify(execFile)('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']);

	return Number(stdout) === CRITICAL_PRESSURE;
}

/** The kinds of pages that `vm_stat` counts and that macOS gives to a program that asks for memory. */
const REUSABLE = ['free', 'speculative', 'inactive', 'purgeable'];

/**
 * Adds up what programs can still use, from what `vm_stat` prints.
 *
 * @param {string} printed Its output.
 * @returns {number} Bytes.
 * @throws {Error} When a count is missing.
 */
export function countReusable(printed) {
	const numberAfter = (pattern) => {
		const found = pattern.exec(printed);

		if (!found) {
			throw new Error(`vm_stat printed nothing that matches ${pattern}`);
		}

		return Number(found[1]);
	};
	const pageSize = numberAfter(/page size of (\d+) bytes/);

	return REUSABLE.reduce(
		(sum, kind) => sum + numberAfter(new RegExp(`^Pages ${kind}:\\s+(\\d+)`, 'm')) * pageSize,
		0,
	);
}

/**
 * Returns how much of the memory that a container uses holds files that nothing read again lately. Linux gives it to a
 * program that asks for memory.
 *
 * @param {{ own?: string, root?: string }} [places] The file that names the group of this process, and the folder of all
 *     groups.
 * @returns {number} Bytes, 0 where the system does not say.
 */
export function readFileCache({ own = '/proc/self/cgroup', root = '/sys/fs/cgroup' } = {}) {
	if (!existsSync(own)) {
		return 0;
	}

	const [, group = '/'] = /^0::(.*)$/m.exec(readFileSync(own, 'utf8')) ?? [];
	// A container can see its own group as the root, whatever its name is outside.
	const file = [join(root, group), root].map((folder) => join(folder, 'memory.stat')).find(existsSync);

	return Number((file && /^inactive_file (\d+)$/m.exec(readFileSync(file, 'utf8'))?.[1]) ?? 0);
}

/**
 * Returns the bytes that programs can still use. On macOS, Node.js 22 and early versions of 24 count only free pages, and
 * in a container every version counts the files that Linux keeps in memory as used.
 */
async function readAvailable(isLimited) {
	if (process.platform === 'darwin') {
		return countReusable((await promisify(execFile)('/usr/bin/vm_stat')).stdout);
	}

	return process.availableMemory() + (isLimited ? readFileCache() : 0);
}

/**
 * Reads the memory of this computer, or of the container that limits this process.
 *
 * @returns {Promise<Reading>} The reading.
 */
export async function readMemory() {
	const limit = process.constrainedMemory();
	const isLimited = limit > 0 && limit < totalmem();
	const [available, isCritical] = await Promise.all([readAvailable(isLimited), isPressureCritical()]);

	return { available, total: isLimited ? limit : totalmem(), isCritical };
}

/**
 * Returns a number of bytes in gigabytes, for a person to read.
 *
 * @param {number} bytes The number.
 */
export const inGigabytes = (bytes) => `${(bytes / GB).toFixed(1)} GB`;

/**
 * Watches memory until `end`. When it runs low, everything that was added with `onLow` is stopped at once, and nothing
 * heavy can start any more.
 *
 * @param {object} [services] Replacements for tests, and who hears of a reading that failed.
 * @param {typeof readMemory} [services.read] Reads the computer's memory.
 * @param {() => Promise<number | null>} [services.measure] Reads the memory of this process with all it started.
 * @param {number} [services.everyMs] How often to do so.
 * @param {(line: string) => void} [services.report] Receives what went wrong with a reading.
 * @returns {Promise<MemoryWatch & { end: () => { peak: number | null, available: number } }>} The watch. `end` stops it and
 *     returns the most memory that this process and all it started used, and what was available last, in bytes.
 */
export async function watchMemory({
	read = readMemory,
	measure = () => memoryOf(SELF.pid),
	everyMs = EVERY_MS,
	report = console.error,
} = {}) {
	const stops = [];
	let latest = await read();
	let peak = null;
	let reason = null;
	let hasEnded = false;
	let failed = 0;
	let timer;

	const needed = Math.min(MOST_NEEDED, latest.total / 4);
	const describe = () =>
		latest.isCritical && latest.available >= needed / 2
			? 'the system reports that memory is running out'
			: `only ${inGigabytes(latest.available)} of memory is free`;

	const giveUp = (why) => {
		reason = `it was stopped to protect this computer, because ${why}`;
		stops.forEach((stop) => stop());
	};
	const look = async () => {
		try {
			const [reading, used] = await Promise.all([read(), measure()]);

			if (hasEnded) {
				return;
			}

			failed = 0;
			latest = reading;
			peak = used === null ? peak : Math.max(peak ?? 0, used);

			if (!reason && (latest.isCritical || latest.available < needed / 2)) {
				giveUp(describe());
			}
		} catch (error) {
			// Everything is stopped at the end, the programs of a reading that is under way included.
			if (hasEnded) {
				return;
			}

			failed += 1;
			report(`Memory could not be read, ${failed} of ${MOST_FAILED} times in a row: ${error.message}`);

			if (failed === MOST_FAILED) {
				giveUp(`its memory could not be read: ${error.message}`);
			}
		}

		if (!reason) {
			timer = setTimeout(look, everyMs);
		}
	};

	await look();

	return {
		require: () => {
			if (reason) {
				throw new CliError(reason, EXIT.lowMemory);
			}

			if (latest.isCritical || latest.available < needed) {
				throw new CliError(
					`it was not started, because ${describe()} and it needs ${inGigabytes(needed)}`,
					EXIT.lowMemory,
				);
			}
		},
		hasPlenty: () => !latest.isCritical && latest.available >= latest.total / 2,
		reason: () => reason,
		onLow: (stop) => {
			stops.push(stop);

			if (reason) {
				stop();
			}
		},
		end: () => {
			hasEnded = true;
			clearTimeout(timer);

			return { peak, available: latest.available };
		},
	};
}
