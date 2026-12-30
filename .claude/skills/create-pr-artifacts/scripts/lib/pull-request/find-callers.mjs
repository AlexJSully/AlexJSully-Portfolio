// Finds where code uses a name, however a language spells it: where the pull request had to change such a use, and where
// a commit still has the name.
import { readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { escapePattern } from '../core/text/guard.mjs';
import { MAX_FILES, listFiles } from '../project/list-files.mjs';
import { NOT_REVIEWED, kindOf } from './applicability.mjs';
import { holdsName } from './code-names.mjs';

/** The most uses that are named for one name, and for all of them together. */
const MOST_EACH = 3;
const MOST_USES = 24;

/** The longest line that is shown whole, and the largest file that is searched. */
const MAX_LINE = 140;
const MAX_FILE_BYTES = 400_000;

/** A name that is told from an ordinary word: one of several words, or with a sign inside. */
const DISTINCT = /[a-z\d][A-Z]|\w[-_./ =:]+\w/;

/** What a search can take as it is, inside double quotes and in every shell. */
const SEARCHABLE = /^[\w \-./=:]+$/;

/** A line of a document that is a sentence, a heading, a list or a row of a table, and no code. */
const PROSE = /^\s*(?:[|#>*]|- |\d+\. )|(?:^|\s)[A-Za-z]+(?: [a-z]+){4}/;

/** A document that tells the past, where an old name belongs. */
const HISTORY = /(?:^|\/)[^/]*(?:changelog|changes|history|release|migrat|upgrad)[^/]*$/i;

/**
 * Returns a pattern for every spelling of a name, such as `noColour`, `NoColour` and `no_colour`, to match in any case. The
 * `s` of several, as in `customIDs`, stays with its letters.
 *
 * @param {string} name The name.
 * @returns {string} The source of an extended regular expression.
 */
export function spellingsOf(name) {
	return escapePattern(name)
		.replace(/(?<=\w)[-_](?=\w)/g, '[-_]?')
		.replace(/(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])(?![A-Z]s(?![a-z]))/g, '[-_]?');
}

/**
 * Writes the command that finds names in the code of a caller.
 *
 * @param {string[]} names What to find.
 * @returns {{ command: string | null, common: string[] }} The command, or `null` when no name can be searched for, and the
 *     names that are left out because they are ordinary words or hold signs that a shell reads.
 */
export function searchFor(names) {
	const each = [...new Set(names)];
	const isSearched = (name) => DISTINCT.test(name) && SEARCHABLE.test(name);
	const patterns = each.filter(isSearched).map((name) => spellingsOf(name).replace(/^-+/, ''));

	return {
		command: patterns.length > 0 ? `git grep -nIiE -e "${patterns.join('|')}"` : null,
		common: each.filter((name) => !isSearched(name)),
	};
}

/** Splits a patch into the lines that go and the lines that come in their place. */
function editsOf(patch) {
	const edits = [];
	let isOpen = false;

	for (const line of patch.split('\n')) {
		if (line.startsWith('-')) {
			if (!isOpen || edits.at(-1).added.length > 0) {
				edits.push({ removed: [], added: [] });
			}

			edits.at(-1).removed.push(line.slice(1).trim());
			isOpen = true;
		} else if (line.startsWith('+') && isOpen) {
			edits.at(-1).added.push(line.slice(1).trim());
		} else if (!line.startsWith('\\')) {
			isOpen = false;
		}
	}

	return edits;
}

/** Returns the line that takes the place of another, which has the most words in common, or `null` when that is too few. */
function replacementOf(line, added) {
	const words = new Set(line.match(/\w+/g));
	const shared = (other) => new Set((other.match(/\w+/g) ?? []).filter((word) => words.has(word))).size;
	const best = added.toSorted((one, other) => shared(other) - shared(one))[0];

	return best && shared(best) * 2 >= words.size - 1 ? best : null;
}

/** Says how well a file shows a use: a document or an example first, then a test. Returns 0 for any other. */
function rankOf(path) {
	const kind = kindOf(path);

	if (['generated', 'lockfile'].includes(kind)) {
		return 0;
	}

	return kind === 'docs' || /(?:^|\/)(?:examples?|samples?|demos?|playground)\//i.test(path)
		? 2
		: Number(kind === 'test');
}

/** Puts the first of each group before the second of any. */
function spread(items, groupOf) {
	const groups = Object.values(Object.groupBy(items, groupOf));
	const longest = Math.max(0, ...groups.map(({ length }) => length));

	return Array.from({ length: longest }, (_, index) => groups.flatMap((group) => group[index] ?? [])).flat();
}

/**
 * Finds where a pull request had to change its own uses of a name: in its documentation, its examples and its tests.
 *
 * @param {import('./github.mjs').ChangedFile[]} files The changed files.
 * @param {string[]} names The names.
 * @returns {string[]} One text for each use, with the code before and after, for the first few uses of each name.
 */
export function findCallers(files, names) {
	const ranked = files
		.map(({ path, patch }) => ({ path, patch, rank: rankOf(path) }))
		.filter(({ patch, rank }) => patch && rank > 0 && patch.length < MAX_FILE_BYTES)
		.sort((one, other) => other.rank - one.rank)
		.map((file) => ({ ...file, edits: editsOf(file.patch) }));

	return names
		.flatMap((name) => {
			const pattern = new RegExp(`(?<![A-Za-z])${spellingsOf(name)}(?![A-Za-z])`, 'i');
			const uses = ranked.flatMap(({ path, edits }) =>
				edits.flatMap(({ removed, added }) =>
					removed
						.filter(
							(line) =>
								pattern.test(line) &&
								line.length <= MAX_LINE &&
								!(kindOf(path) === 'docs' && PROSE.test(line)),
						)
						.map((line) => ({ path, line, instead: replacementOf(line, added) })),
				),
			);
			const each = uses.filter(({ line }, index) => uses.findIndex((other) => other.line === line) === index);

			return spread(each, ({ path }) => extname(path))
				.slice(0, MOST_EACH)
				.map(
					({ path, line, instead }) =>
						`- ${name}, in ${path}: ${line}${instead ? `\n  now: ${instead.slice(0, MAX_LINE)}` : ''}`,
				);
		})
		.slice(0, MOST_USES);
}

/**
 * Finds where a commit still has names that are gone, outside files that are made by a tool, documents that tell the past,
 * and folders with built, installed or hidden files other than `.github`.
 *
 * @param {string} root The folder with the code of the commit.
 * @param {string[]} names The names. An ordinary word is left out, because it stands everywhere.
 * @returns {{ left: Record<string, { path: string, line: number }[]>, isComplete: boolean }} The first line of each file, by
 *     name, and whether every other file was searched, of which one can be too large.
 */
export function findLeft(root, names) {
	const searched = [...new Set(names)].filter((name) => DISTINCT.test(name));
	const left = Object.fromEntries(searched.map((name) => [name, []]));
	const paths = searched.length > 0 ? listFiles(root, ['.github']) : [];
	let isComplete = paths.length < MAX_FILES;

	for (const path of paths) {
		const kind = kindOf(path);

		if (NOT_REVIEWED.includes(kind) || (kind === 'docs' && HISTORY.test(path))) {
			continue;
		}

		if (statSync(join(root, path)).size > MAX_FILE_BYTES) {
			isComplete = false;
			continue;
		}

		const text = readFileSync(join(root, path), 'utf8');

		for (const name of searched.filter((each) => holdsName(text, each))) {
			const line = text.split('\n').findIndex((each) => holdsName(each, name)) + 1;

			left[name].push({ path, line });
		}
	}

	return { left, isComplete };
}
