// Writes text as code, in an error or in a demo's text, and takes the marks of code out of one.

/**
 * Puts a text in backticks.
 *
 * @param {string} text The text.
 * @returns {string} The text as code, in which a backtick is a straight quote.
 */
export const code = (text) => `\`${text.replaceAll('`', "'")}\``;

/**
 * Returns text without the backticks around its code, for a place that shows them as characters.
 *
 * @param {string} text The text.
 * @returns {string} The same words.
 */
export const withoutBackticks = (text) => text.replaceAll('`', '');
