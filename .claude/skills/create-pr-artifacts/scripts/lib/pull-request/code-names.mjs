// Finds the names of code in a text, so that a page can check them against the lines it shows and set them as code.

/** A name in backticks on its own. A path, a command or a value in backticks is none. */
const QUOTED = /`([A-Za-z_$][\w$]*)(?:\(\))?`/g;

/** A word with a capital or an underscore inside, and a word that opens a sentence with a small letter, outside backticks. */
const JOINED = /(?<![\w`$./-])(?:[a-z][a-z\d]*[A-Z]\w*|[A-Za-z]+_\w+)(?![\w`/-])/g;
const OPENING = /(?:^|[.!?]\s+)([a-z][\w$]*)(?=[\s,;:.])/g;

/** Words in backticks that every language has. */
const VALUES = new Set(['true', 'false', 'null', 'nil', 'None', 'True', 'False', 'undefined']);

/**
 * Returns whether a name stands in a text on its own, and not as a part of a longer one.
 *
 * @param {string} text The text, such as lines of code.
 * @param {string} name The name.
 * @returns {boolean} Whether it does.
 */
export function holdsName(text, name) {
	const literal = name.replace(/[.*+?^${}()|[\]\\/-]/g, String.raw`\$&`);
	const starts = /^\w/.test(name) ? String.raw`(?<!\w)` : '';
	const ends = /\w$/.test(name) ? String.raw`(?!\w)` : '';

	return new RegExp(`${starts}${literal}${ends}`).test(text);
}

/**
 * Returns the letters and digits of a text, which every spelling of a name has in common, such as `noColor` and `no_color`.
 *
 * @param {string} text The text.
 * @returns {string} The rest of it, in small letters.
 */
export const lettersOf = (text) => text.replace(/[^\p{L}\d]/gu, '').toLowerCase();

/** Changes the parts of a text that are outside backticks. */
const outside = (text, change) =>
	text.replace(/`[^`]*`|[^`]+/g, (part) => (part.startsWith('`') ? part : change(part)));

/** Returns the words outside backticks that look like names of code. */
function plainNames(text) {
	const plain = text.replace(/`[^`]*`/g, '``');

	return [...(plain.match(JOINED) ?? []), ...[...plain.matchAll(OPENING)].map(([, word]) => word)];
}

/**
 * Returns the names of code in a text that the lines beside it do not hold.
 *
 * @param {string} text The text.
 * @param {string} lines The lines shown with it.
 * @param {string} file The whole file, which tells a name of code from a word that only looks like one.
 * @returns {string[]} The names.
 */
export function namesNotShown(text, lines, file) {
	const quoted = [...text.matchAll(QUOTED)].map(([, name]) => name).filter((name) => !VALUES.has(name));
	const plain = plainNames(text).filter((name) => holdsName(file, name));

	return [...new Set([...quoted, ...plain])].filter((name) => !holdsName(lines, name));
}

/**
 * Puts the names of code in a text that the lines beside it hold into backticks.
 *
 * @param {string} text The text.
 * @param {string} lines The lines shown with it.
 * @returns {string} The text.
 */
export function quoteNames(text, lines) {
	const quote = (word) => (holdsName(lines, word) ? `\`${word}\`` : word);
	const opened = text.replace(OPENING, (found, word) => found.slice(0, found.length - word.length) + quote(word));

	return outside(opened, (part) => part.replace(JOINED, quote));
}
