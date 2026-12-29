// Says where the packages of `runtime/` are installed.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cacheDir } from './run-state.mjs';

/** The folder of this skill that pins the packages. */
export const RUNTIME_SOURCE = resolve(import.meta.dirname, '..', '..', 'runtime');

/**
 * Returns the folder in which the packages are installed. Its name follows the lockfile, so that another version of any
 * of them is installed beside it.
 *
 * @returns {string} The folder, which may not exist yet.
 */
export function runtimeDir() {
	const lock = readFileSync(join(RUNTIME_SOURCE, 'package-lock.json'));

	return join(cacheDir(), `runtime-${createHash('sha256').update(lock).digest('hex').slice(0, 12)}`);
}
