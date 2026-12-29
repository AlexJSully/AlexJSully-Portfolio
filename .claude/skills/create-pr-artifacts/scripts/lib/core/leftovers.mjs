// Records what heavy work starts, so that a later command can stop what is left of work that was killed.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SELF, isAlive, isProven } from './process-table.mjs';
import { onChildren, stopLeader } from './processes.mjs';

/** Name of a record, which starts with its owner. */
const RECORD = /^\d+-\d+\.json$/;

/**
 * What is recorded about work that needs much memory.
 *
 * @typedef {import('./process-table.mjs').Identity & { name: string, about: string, children: import('./process-table.mjs').Identity[] }} WorkRecord
 */

/**
 * Records this process, and from now on every process that it starts and has not seen stop.
 *
 * @param {string} folder Folder of the records, which is created when it is missing.
 * @param {{ name: string, about: string }} work What this process does, and for which pull request.
 * @returns {() => void} How to remove the record at the end.
 */
export function recordWork(folder, work) {
	const file = join(folder, `${SELF.pid}-${SELF.startedAt}.json`);

	mkdirSync(folder, { recursive: true });

	const forget = onChildren((children) => writeFileSync(file, JSON.stringify({ ...work, ...SELF, children })));

	return () => {
		forget();
		rmSync(file);
	};
}

/** Returns the records of a folder with their files. One that its owner removes meanwhile is left out. */
function readRecords(folder) {
	mkdirSync(folder, { recursive: true });

	return readdirSync(folder)
		.filter((name) => RECORD.test(name))
		.flatMap((name) => {
			const file = join(folder, name);

			try {
				return [{ file, record: JSON.parse(readFileSync(file, 'utf8')) }];
			} catch (error) {
				// A record is empty for the moment in which its owner writes it.
				if (error.code === 'ENOENT' || error instanceof SyntaxError) {
					return [];
				}

				throw error;
			}
		});
}

/**
 * Stops what is left of work whose process was killed. A process is stopped only when it is certainly the recorded one.
 *
 * @param {string} folder Folder of the records.
 * @returns {Promise<number>} How many processes were stopped, each with everything it started.
 */
export async function stopLeftovers(folder) {
	let stopped = 0;

	for (const { file, record } of readRecords(folder)) {
		if (isAlive(record)) {
			continue;
		}

		for (const child of record.children.filter(isProven)) {
			await stopLeader(child.pid);
			stopped += 1;
		}

		rmSync(file, { force: true });
	}

	return stopped;
}

/**
 * Stops the same work for the same pull request in another process, which an earlier command left in the background.
 *
 * @param {string} folder Folder of the records.
 * @param {{ name: string, about: string }} work The work.
 * @returns {Promise<number>} How many were stopped.
 */
export async function stopEarlier(folder, { name, about }) {
	const earlier = readRecords(folder).filter(
		({ record }) => record.name === name && record.about === about && record.pid !== SELF.pid && isProven(record),
	);

	for (const { record } of earlier) {
		await stopLeader(record.pid);
	}

	await stopLeftovers(folder);

	return earlier.length;
}
