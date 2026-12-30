// Reads which lines a patch changes, and cuts the lines a tour stop shows out of a file.
import { redactFile } from '../core/text/guard.mjs';

/** The most lines one stop shows. The rest is one click away on GitHub. */
export const MAX_EXCERPT_LINES = 40;

/**
 * Returns the numbers of the lines a patch adds and removes.
 *
 * @param {string} patch Unified diff hunks.
 * @returns {{ base: Set<number>, head: Set<number> }} Removed lines by base number, added lines by head number.
 */
export function changedLines(patch) {
	const changed = { base: new Set(), head: new Set() };
	let base = 0;
	let head = 0;

	for (const line of patch.split('\n')) {
		const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);

		if (hunk) {
			base = Number(hunk[1]);
			head = Number(hunk[2]);
		} else if (line.startsWith('+')) {
			changed.head.add(head);
			head += 1;
		} else if (line.startsWith('-')) {
			changed.base.add(base);
			base += 1;
		} else if (!line.startsWith('\\')) {
			base += 1;
			head += 1;
		}
	}

	return changed;
}

/**
 * Finds the changed file that a path stands for on one commit, because a moved file has another path before the change.
 *
 * @template {{ path: string, previousPath?: string }} File
 * @param {File[]} files The changed files.
 * @param {string} side The commit, base or head.
 * @param {string} path The path on that commit.
 * @returns {File | undefined} The file, if the pull request changes it.
 */
export const changedFileAt = (files, side, path) =>
	files.find((file) => path === ((side === 'base' && file.previousPath) || file.path));

/**
 * Lines of a file, as one stop shows them.
 *
 * @typedef {{ rows: { number: number, text: string, changed: boolean }[], hidden: number }} Excerpt
 */

/**
 * Cuts lines out of a file, replaces private values in them, and marks the ones the pull request changed.
 *
 * @param {string} content The whole file.
 * @param {[number, number]} lines First and last line.
 * @param {Set<number>} changed Numbers of the changed lines.
 * @returns {Excerpt} The lines shown, and how many of the range are not.
 */
export function excerptOf(content, [first, last], changed) {
	const all = redactFile(content)
		.split('\n')
		.slice(first - 1, last);
	const rows = all.slice(0, MAX_EXCERPT_LINES).map((text, index) => ({
		number: first + index,
		text: text.trimEnd(),
		changed: changed.has(first + index),
	}));

	return { rows, hidden: all.length - rows.length };
}

/**
 * Counts the lines of a text file, not counting the empty string after a final line break.
 *
 * @param {string} content The whole file.
 * @returns {number} The number of the last line.
 */
export function lineCount(content) {
	return content.replace(/\n$/, '').split('\n').length;
}
