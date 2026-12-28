// Writes text as code, in an error or in a demo's text.

/**
 * Puts a text in backticks.
 *
 * @param {string} text The text.
 * @returns {string} The text as code, in which a backtick is a straight quote.
 */
export const code = (text) => `\`${text.replaceAll('`', "'")}\``;
