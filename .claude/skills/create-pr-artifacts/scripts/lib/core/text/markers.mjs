// The marks that tie sentences to their sources, such as `[^retry]` after a sentence.

/** The mark of a source, outside of code. */
export const MARKER = /\[\^([a-z][a-z0-9-]*)\]/gi;

/** The source that stands for what the scripts recorded for a page. */
export const RUN = 'run';

/** Code in backticks, in which nothing is a mark. */
const CODE = /(`[^`]*`)/;

/** Marks that follow each other, with what ends the sentence before them. */
const MARKS = /((?:\[\^[a-z][a-z0-9-]*\]\s*)+)/i;

/**
 * Changes the parts of a text that are not code in backticks.
 *
 * @param {string} text The text.
 * @param {(part: string) => string} change Returns what takes the place of a part.
 * @returns {string} The text.
 */
export const outsideCode = (text, change) =>
	text
		.split(CODE)
		.map((part, index) => (index % 2 === 1 ? part : change(part)))
		.join('');

/** Returns text without the marks of its sources. */
export const withoutMarkers = (text) => outsideCode(text, (part) => part.replace(MARKER, ''));

/**
 * One part of a text, with the sources that it names.
 *
 * @typedef {{ text: string, ids: string[] }} Part
 */

/**
 * Splits a text after each mark. A mark stands for every sentence before it, back to the mark before that one.
 *
 * @param {string} text The text.
 * @returns {Part[]} Its parts. Only the last one can name no source.
 */
export function partsOf(text) {
	const parts = [{ text: '', ids: [] }];

	text.split(CODE).forEach((piece, index) => {
		if (index % 2 === 1) {
			addWords(parts, piece);

			return;
		}

		piece.split(MARKS).forEach((words, place) => {
			if (place % 2 === 1) {
				parts.at(-1).ids.push(...[...words.matchAll(MARKER)].map(([, id]) => id));
			} else {
				addWords(parts, words);
			}
		});
	});

	return parts.map((part) => ({ ...part, text: part.text.trim() })).filter((part) => part.text);
}

/** Adds words to the part that is open. What only ends a sentence belongs to the part that a mark has closed. */
function addWords(parts, words) {
	const last = parts.at(-1);

	if (last.ids.length === 0 || !/[\p{L}\p{N}`]/u.test(words)) {
		last.text += words.replace(last.ids.length > 0 ? /\s+$/ : /$^/, '');
	} else {
		parts.push({ text: words, ids: [] });
	}
}
