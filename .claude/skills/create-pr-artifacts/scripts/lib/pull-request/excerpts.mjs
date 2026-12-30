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

/** Pairs the lines of both commits as a patch does, up to a line number that both reach. A line that is on one commit has no partner. */
function pairLines(patch, until) {
	const pairs = [];
	let base = 1;
	let head = 1;
	const keep = (isBefore) => {
		while (isBefore()) {
			pairs.push({ base, head });
			base += 1;
			head += 1;
		}
	};

	for (const line of patch ? patch.split('\n') : []) {
		const hunk = /^@@ -(\d+)(?:,(\d+))? /.exec(line);

		if (hunk) {
			// A hunk that takes no line of the base commit names the line above it.
			const start = Number(hunk[1]) + (hunk[2] === '0' ? 1 : 0);

			keep(() => base < start);
		} else if (line.startsWith('+')) {
			pairs.push({ head });
			head += 1;
		} else if (line.startsWith('-')) {
			pairs.push({ base });
			base += 1;
		} else if (!line.startsWith('\\')) {
			pairs.push({ base, head });
			base += 1;
			head += 1;
		}
	}

	keep(() => base <= until || head <= until);

	return pairs;
}

/**
 * Finds the stretch of a file that lines of both commits stand for together. Only two versions of one stretch can be
 * compared: a line that one of them leaves out would look added or removed.
 *
 * @param {{ path: string, previousPath?: string, patch?: string }[]} files The changed files.
 * @param {string} path The file.
 * @param {[number, number]} base First and last line on the base commit.
 * @param {[number, number]} head First and last line on the head commit.
 * @returns {{ base: [number, number], head: [number, number] } | null} The lines of each commit that show all of it, or
 *     nothing when the two are apart from each other, or GitHub sent no patch.
 */
export function sharedStretch(files, path, base, head) {
	const changed = changedFileAt(files, 'head', path);

	if (changed && !changed.patch) {
		return null;
	}

	const pairs = pairLines(changed?.patch, Math.max(base[1], head[1]));
	const spanOf = (side, lines) => lines.map((number) => pairs.findIndex((pair) => pair[side] === number));
	const [older, newer] = [spanOf('base', base), spanOf('head', head)];

	if (older[0] > newer[1] + 1 || newer[0] > older[1] + 1) {
		return null;
	}

	const shown = pairs.slice(Math.min(older[0], newer[0]), Math.max(older[1], newer[1]) + 1);
	const linesOf = (side) => {
		const numbers = shown.map((pair) => pair[side]).filter(Boolean);

		return [numbers[0], numbers.at(-1)];
	};

	return { base: linesOf('base'), head: linesOf('head') };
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
 * Returns some lines of a text.
 *
 * @param {string} content The whole text.
 * @param {[number, number]} lines First and last line.
 * @returns {string[]} The lines.
 */
export const linesAt = (content, [first, last]) => content.split('\n').slice(first - 1, last);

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
export function excerptOf(content, lines, changed) {
	const [first] = lines;
	const all = linesAt(redactFile(content), lines);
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
