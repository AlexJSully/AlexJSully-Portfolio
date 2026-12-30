// Records what heavy work starts, so that a later command can stop what is left of work that was killed.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CliError } from '../cli-error.mjs';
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

	const forget = onChildren((children) => {
		// A rename puts the whole record in place at once, so that nobody reads a part of it.
		writeFileSync(`${file}.new`, JSON.stringify({ ...work, ...SELF, children }));
		renameSync(`${file}.new`, file);
	});

	return () => {
		forget();
		rmSync(file);
	};
}

/** Returns the records of a folder with their files, without one that its owner removes meanwhile. A damaged one throws. */
function readRecords(folder) {
	mkdirSync(folder, { recursive: true });

	return readdirSync(folder)
		.filter((name) => RECORD.test(name))
		.flatMap((name) => {
			const file = join(folder, name);

			try {
				return [{ file, record: JSON.parse(readFileSync(file, 'utf8')) }];
			} catch (error) {
				if (error.code === 'ENOENT') {
					return [];
				}

				if (error instanceof SyntaxError) {
					throw new CliError(
						`${file} is damaged, so what its command left running is unknown. Look for such programs, and then delete the file.`,
					);
				}

				throw error;
			}
		});
}

/**
 * Stops what is left of work whose process was killed. A process is stopped only when it is certainly the recorded one, and
 * its record stays while that cannot be told.
 *
 * @param {string} folder Folder of the records.
 * @returns {Promise<{ stopped: number, unsure: number[] }>} How many processes were stopped, each with everything it
 *     started, and the ids of those that can be recorded ones or others.
 */
export async function stopLeftovers(folder) {
	const unsure = [];
	let stopped = 0;

	for (const { file, record } of readRecords(folder)) {
		if (isAlive(record)) {
			continue;
		}

		// A stopped process keeps its id until its parent has asked how it ended, so it is not looked for again.
		const { proven = [], other = [] } = Object.groupBy(record.children, (child) =>
			isProven(child) ? 'proven' : 'other',
		);

		for (const { pid } of proven) {
			await stopLeader(pid);
			stopped += 1;
		}

		const left = other.filter(isAlive);

		if (left.length > 0) {
			unsure.push(...left.map(({ pid }) => pid));
		} else {
			rmSync(file, { force: true });
		}
	}

	return { stopped, unsure };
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
