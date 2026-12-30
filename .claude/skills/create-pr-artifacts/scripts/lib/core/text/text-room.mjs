// Estimates how wide a text is, where a page has not drawn it yet.

/** Characters that are about as wide as two others: those of Chinese, Japanese and Korean, and emoji. */
const WIDE =
	/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uff60]|\p{Emoji_Presentation}/u;

/** How wide a capital is against a small letter, where the letters of a font differ in width. */
const CAPITAL = 1.25;
const WIDE_CAPITAL = 1.7;

/** Returns the width of one character, against a small letter. */
function widthOf(character, isMonospace) {
	if (WIDE.test(character)) {
		return 2;
	}

	if (isMonospace || !/\p{Lu}/u.test(character)) {
		return 1;
	}

	return /[MW]/.test(character) ? WIDE_CAPITAL : CAPITAL;
}

/**
 * Returns about how many small letters are as wide as a text.
 *
 * @param {string} text The text.
 * @param {{ isMonospace?: boolean }} [font] Whether all of its letters have the same width.
 * @returns {number} The number, which can be a fraction.
 */
export const roomOf = (text, { isMonospace = false } = {}) =>
	[...text].reduce((sum, character) => sum + widthOf(character, isMonospace), 0);
