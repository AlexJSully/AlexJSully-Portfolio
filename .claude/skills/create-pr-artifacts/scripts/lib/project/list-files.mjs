// Lists the files of a downloaded project, without the folders that hold no code of its own.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** How many files are listed before no further folder is opened. */
export const MAX_FILES = 6000;

/** Folders that hold no code of the project's own. */
const SKIPPED = /^(?:node_modules|vendor|dist|build|out|target|coverage|venv|__pycache__)$|^\./;

/**
 * Returns whether a file is in none of the folders that hold no code of the project's own.
 *
 * @param {string} path Its path in the project.
 * @param {string[]} [hidden] Names of hidden folders whose files count as well.
 * @returns {boolean} Whether it is.
 */
export const isOwn = (path, hidden = []) =>
	path
		.split('/')
		.slice(0, -1)
		.every((name) => hidden.includes(name) || !SKIPPED.test(name));

/**
 * Lists the files under a folder that may hold code of the project's own.
 *
 * @param {string} root The folder.
 * @param {string[]} [hidden] Names of hidden folders whose files are listed as well.
 * @returns {string[]} Their paths in it, the ones nearest to it first.
 */
export function listFiles(root, hidden = []) {
	const paths = [];
	const waiting = [''];

	while (waiting.length > 0 && paths.length < MAX_FILES) {
		const folder = waiting.shift();

		for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
			const path = folder ? `${folder}/${entry.name}` : entry.name;

			if (entry.isDirectory() && (hidden.includes(entry.name) || !SKIPPED.test(entry.name))) {
				waiting.push(path);
			} else if (entry.isFile()) {
				paths.push(path);
			}
		}
	}

	return paths;
}
