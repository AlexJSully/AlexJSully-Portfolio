// Checks that the code which a sentence names exists, because an invented name reads just like a real one.
import { VALUES, holdsName, namesNotShown } from '../code-names.mjs';

/** What stands in backticks, and a number or a name of code in it. */
const CODE = /`([^`]+)`/g;
const NAME = /(?<![\w.])\d\w*(?:\.\d\w*)?|[A-Za-z_$][\w$]*/g;

/** What looks like a file or a folder. */
const PLACE = /^[\w@.[\]()+-]+(?:\/[\w@.[\]()+-]+)*\/?$/;

/**
 * Where the names of a text may stand.
 *
 * @typedef {object} Held
 * @property {string} text The code and the words that prove the text.
 * @property {string} [whole] The whole files that the code is from, which tell a name of code from a word that only looks
 *     like one.
 * @property {boolean} [isAnywhere] Whether a name may also stand anywhere in either commit.
 */

/** Returns whether a file or a folder of either commit has this path. */
async function isPlace(path, { files, commits }) {
	if (!PLACE.test(path)) {
		return false;
	}

	const folder = path.replace(/\/?$/, '/');

	if (files.some((file) => file.path === path || file.path.startsWith(folder))) {
		return true;
	}

	const contents = path.endsWith('/')
		? []
		: await Promise.all(['head', 'base'].map((side) => commits.getFile(side, path)));

	if (contents.some((content) => content !== null)) {
		return true;
	}

	// Every file is listed only for a path, because a name alone can stand for much else.
	if (!path.includes('/')) {
		return false;
	}

	const lists = await Promise.all(['head', 'base'].map((side) => commits.list(side)));

	return lists.flat().some((file) => file.startsWith(folder));
}

/**
 * Returns whether a name stands anywhere in either commit.
 *
 * @param {string} name The name, or other words.
 * @param {{ commits: import('../../project/commits.mjs').Commits }} places The two commits.
 * @returns {Promise<boolean>} Whether it does.
 */
export async function isInProject(name, { commits }) {
	for (const side of ['head', 'base']) {
		const { places } = await commits.search(side, name);

		if (places.length > 0) {
			return true;
		}
	}

	return false;
}

/** Returns whether every name in a piece of code is where it may be. */
async function isKnown(code, { text, isAnywhere = false }, places) {
	const plain = code.replace(/\(\)$/, '');

	const names = (plain.match(NAME) ?? [plain]).filter((name) => !VALUES.has(name) && !holdsName(text, name));

	if (names.length === 0 || holdsName(text, plain) || (await isPlace(plain, places))) {
		return true;
	}

	for (const name of names) {
		if (!isAnywhere || !(await isInProject(name, places))) {
			return false;
		}
	}

	return true;
}

/**
 * Returns the code that a text names and that is not where it may be.
 *
 * @param {string} text The text.
 * @param {Held} held Where it may be.
 * @param {{ files: import('../github.mjs').ChangedFile[], commits: import('../../project/commits.mjs').Commits }} places
 *     The changed files and the two commits.
 * @returns {Promise<string[]>} What is not there, each once.
 */
export async function unknownNames(text, held, places) {
	const quoted = [...new Set([...text.matchAll(CODE)].map(([, code]) => code))];
	const known = await Promise.all(quoted.map((code) => isKnown(code, held, places)));
	const plain = namesNotShown(text.replace(CODE, '``'), held.text, held.whole ?? held.text);

	return [...quoted.filter((_, index) => !known[index]), ...plain];
}
