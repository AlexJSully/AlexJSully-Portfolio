// Does the work that needs much memory, such as a build, while no other such work runs on this computer.
import { join } from 'node:path';
import { CliError, EXIT } from '../cli-error.mjs';
import { cacheDir } from '../run-state.mjs';
import { recordWork, stopLeftovers } from './leftovers.mjs';
import { holderOf, lock } from './lock.mjs';
import { inGigabytes, watchMemory } from './memory.mjs';
import { SELF } from './process-table.mjs';
import { killAll } from './processes.mjs';

/** Names the process whose heavy work starts another command of this skill, as a demo of the skill itself does. */
const WITHIN = 'CREATE_PR_ARTIFACTS_WITHIN';

/**
 * Lets a command of this skill run inside the heavy work of this process, which would refuse it otherwise.
 *
 * @returns {Record<string, string>} The variable to add to the command's environment.
 */
export const insideThis = () => ({ [WITHIN]: String(SELF.pid) });

/**
 * Returns the folder in which heavy work is recorded.
 *
 * @param {NodeJS.ProcessEnv} [env] Environment that can name another cache folder.
 * @returns {string} Absolute path, which may not exist yet.
 */
export const workFolder = (env = process.env) => join(cacheDir(env), 'running');

/** Returns what names the pull request of a run. */
const pullRequestOf = ({ repo, number }) => `${repo}#${number}`;

/**
 * Names the background work of a run, for a later command to find.
 *
 * @param {Record<string, any>} run The run.
 * @returns {{ name: string, about: string }} The work.
 */
export const preparing = (run) => ({ name: 'prepare', about: pullRequestOf(run) });

/**
 * Does heavy work alone and with memory watched. A build refuses to wait for another build, since whoever started both
 * has to know. Anything else waits.
 *
 * @template T
 * @param {'build' | 'prepare'} name What the work is.
 * @param {Record<string, any>} run The run.
 * @param {(memory: import('./memory.mjs').MemoryWatch) => Promise<T>} work The work.
 * @param {(line: string) => void} report Receives progress.
 * @returns {Promise<{ result: T, memory: { peak: number | null, available: number } }>} What the work returned, the most
 *     memory that it used, and what is available now.
 * @throws {CliError} When another build is running.
 */
export async function doAlone(name, run, work, report) {
	const folder = workFolder();
	const path = join(folder, 'heavy.lock');
	const about = pullRequestOf(run);
	const forget = recordWork(folder, { name, about });
	let release = () => {};

	try {
		const left = await stopLeftovers(folder);

		if (left > 0) {
			report(`Stopped ${left} ${left === 1 ? 'process' : 'processes'} that an earlier command left running.`);
		}

		if (holderOf(path)?.pid !== Number(process.env[WITHIN])) {
			release = await lock(path, { about: { name, about, dir: run.dir }, onHeld: refuseOrWait(name, report) });
		}

		const memory = await watchMemory();
		let used;
		let result;

		memory.onLow(killAll);

		try {
			result = await work(memory);
		} finally {
			used = memory.end();
		}

		return { result, memory: used };
	} finally {
		release();
		forget();
	}
}

/** Returns what to do while other heavy work runs. */
function refuseOrWait(name, report) {
	let isReported = false;

	return (holder) => {
		if (name === 'build' && holder.name === 'build') {
			throw new CliError(
				`Another build is running, of ${holder.about} (process ${holder.pid}, run folder ${holder.dir}). Two at once can use up the memory of this computer. Wait until it ends, then run this again.`,
				EXIT.busy,
			);
		}

		if (!isReported) {
			report(`Waiting until the ${holder.name} of ${holder.about} (process ${holder.pid}) ends...`);
			isReported = true;
		}
	};
}

/**
 * Describes the memory that heavy work used.
 *
 * @param {{ peak: number | null, available: number }} memory What {@link doAlone} returned.
 * @returns {string} One line.
 */
export function describeMemory({ peak, available }) {
	const used = peak === null ? '' : `this build used about ${inGigabytes(peak)} at most, and `;

	return `Memory: ${used}${inGigabytes(available)} is free now.`;
}
