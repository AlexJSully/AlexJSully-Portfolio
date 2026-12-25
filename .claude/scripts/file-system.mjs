// File-system predicates shared by the skill checks. `isFile` and `isDirectory` follow a symbolic
// link to what it points at, because `npx skills` copies a linked file's contents in its place, so
// a check reads what a recipient receives. `isInside` compares paths as given.
import { statSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';

/**
 * Returns what `path` resolves to once any symbolic link is followed, or `undefined` when it is missing or is a
 * link to nothing or to itself.
 *
 * @param {string} path Absolute path to read.
 * @returns {import('node:fs').Stats | undefined} The resolved entry's details.
 */
function statOf(path) {
	try {
		return statSync(path, { throwIfNoEntry: false });
	} catch (error) {
		// `throwIfNoEntry` covers a link to nothing but not one that loops.
		if (error.code === 'ELOOP') {
			return undefined;
		}

		throw error;
	}
}

/**
 * Returns whether `path` is a regular file once any symbolic link is followed. A missing path or a
 * link to nothing or to itself is not a file.
 *
 * @param {string} path Absolute path to test.
 * @returns {boolean} True when `path` resolves to a regular file.
 */
export function isFile(path) {
	return statOf(path)?.isFile() ?? false;
}

/**
 * Returns whether `path` is a directory once any symbolic link is followed. A missing path or a
 * link to nothing or to itself is not a directory.
 *
 * @param {string} path Absolute path to test.
 * @returns {boolean} True when `path` resolves to a directory.
 */
export function isDirectory(path) {
	return statOf(path)?.isDirectory() ?? false;
}

/**
 * Returns whether `path` is `root` or sits beneath it. Both are compared as given, so pass real
 * paths to rule out a symbolic link leading out of `root`.
 *
 * @param {string} path Absolute path to test.
 * @param {string} root Absolute path of the directory it must stay within.
 * @returns {boolean} True when `path` does not leave `root`.
 */
export function isInside(path, root) {
	const fromRoot = relative(root, path);
	const leavesRoot = fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot);

	return !leavesRoot;
}
