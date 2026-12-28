// Lists the files of a downloaded project, without the folders that hold no code of its own.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** The most files that are listed. */
export const MAX_FILES = 6000;

/** Folders that hold no code of the project's own. */
const SKIPPED = /^(?:node_modules|vendor|dist|build|out|target|coverage|venv|__pycache__)$|^\./;

/**
 * Lists the files under a folder that may hold code of the project's own.
 *
 * @param {string} root The folder.
 * @returns {string[]} Their paths in it, the ones nearest to it first.
 */
export function listFiles(root) {
	const paths = [];
	const waiting = [''];

	while (waiting.length > 0 && paths.length < MAX_FILES) {
		const folder = waiting.shift();

		for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
			const path = folder ? `${folder}/${entry.name}` : entry.name;

			if (entry.isDirectory() && !SKIPPED.test(entry.name)) {
				waiting.push(path);
			} else if (entry.isFile()) {
				paths.push(path);
			}
		}
	}

	return paths;
}
