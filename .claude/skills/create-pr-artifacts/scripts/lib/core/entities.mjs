// Reads the characters that HTML writes by name or by number.

/** The characters that pages write by name. A soft hyphen is not seen, so it is nothing. */
const NAMED = {
	amp: '&',
	apos: "'",
	copy: '©',
	ge: '≥',
	gt: '>',
	hellip: '…',
	ldquo: '“',
	le: '≤',
	lsquo: '‘',
	lt: '<',
	mdash: '\u2014',
	middot: '·',
	nbsp: ' ',
	ndash: '\u2013',
	ne: '≠',
	quot: '"',
	rarr: '→',
	rdquo: '”',
	reg: '®',
	rsquo: '’',
	shy: '',
	sup1: '¹',
	sup2: '²',
	times: '×',
	trade: '™',
};

/** The highest number of a character. */
const LAST_CHARACTER = 0x10ffff;

/** A character by number, which browsers also read without its semicolon, or by name. */
const ENTITY = /&(?:#(\d+);?|#x([\da-f]+);?|([a-z][a-z\d]*);)/gi;

/**
 * Returns text with each character that HTML writes by name or number as itself. One that is not known stays as it is.
 *
 * @param {string} text The text of a page or of an attribute.
 * @returns {string} The text that a reader or a program gets.
 */
export const decodeEntities = (text) =>
	text.replace(ENTITY, (whole, number, hex, name) => {
		if (name) {
			return Object.hasOwn(NAMED, name) ? NAMED[name] : whole;
		}

		const code = number ? Number(number) : Number.parseInt(hex, 16);

		return code <= LAST_CHARACTER ? String.fromCodePoint(code) : whole;
	});
