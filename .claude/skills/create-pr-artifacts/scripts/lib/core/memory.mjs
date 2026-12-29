// Watches how much memory is left on this computer while heavy work runs, and stops that work before it runs out.
import { execFile } from 'node:child_process';
import { totalmem } from 'node:os';
import { promisify } from 'node:util';
import { CliError, EXIT } from './cli-error.mjs';
import { SELF, memoryOf } from './process-table.mjs';

const GB = 2 ** 30;

/** The most memory that has to be free before heavy work starts. A page of a large application and its server fill this. */
const MOST_NEEDED = 2 * GB;

/** How often memory is read. */
const EVERY_MS = 1000;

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

/**
 * Reads the memory of this computer, or of the container that limits this process.
 *
 * @returns {Promise<Reading>} The reading.
 */
export async function readMemory() {
	const limit = process.constrainedMemory();

	return {
		available: process.availableMemory(),
		total: limit > 0 && limit < totalmem() ? limit : totalmem(),
		isCritical: await isPressureCritical(),
	};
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
 * @param {{ read?: typeof readMemory, measure?: () => Promise<number | null>, everyMs?: number }} [services] Replacements
 *     for reading the computer's memory and that of this process with all it started, and how often to do so.
 * @returns {Promise<MemoryWatch & { end: () => { peak: number | null, available: number } }>} The watch. `end` stops it and
 *     returns the most memory that this process and all it started used, and what is available now, in bytes.
 */
export async function watchMemory({ read = readMemory, measure = () => memoryOf(SELF.pid), everyMs = EVERY_MS } = {}) {
	const stops = [];
	let latest = await read();
	let peak = null;
	let reason = null;
	let hasEnded = false;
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

			latest = reading;
			peak = used === null ? peak : Math.max(peak ?? 0, used);

			if (!reason && (latest.isCritical || latest.available < needed / 2)) {
				giveUp(describe());
			}
		} catch (error) {
			// A computer that is out of memory cannot start the programs that read it.
			giveUp(`its memory could not be read: ${error.message}`);
		}

		if (!hasEnded && !reason) {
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

			return { peak, available: process.availableMemory() };
		},
	};
}
