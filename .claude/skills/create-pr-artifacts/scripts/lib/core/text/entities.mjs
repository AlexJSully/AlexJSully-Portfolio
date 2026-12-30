// Reads the characters that HTML writes by name or by number.

/** The marks that a name can put on a letter, such as `eacute`, as the characters that join the letter before them. */
const ACCENTS = {
	acute: '\u0301',
	caron: '\u030c',
	cedil: '\u0327',
	circ: '\u0302',
	grave: '\u0300',
	ring: '\u030a',
	tilde: '\u0303',
	uml: '\u0308',
};
const ACCENTED = new RegExp(`^([a-zA-Z])(${Object.keys(ACCENTS).join('|')})$`);

/** The other characters that pages write by name. A soft hyphen is not seen, so it is nothing. */
const NAMED = {
	AElig: 'Æ',
	Oslash: 'Ø',
	aelig: 'æ',
	amp: '&',
	apos: "'",
	bull: '•',
	copy: '©',
	deg: '°',
	emsp: ' ',
	ensp: ' ',
	ge: '≥',
	gt: '>',
	hellip: '…',
	laquo: '«',
	larr: '←',
	lbrace: '{',
	lcub: '{',
	ldquo: '“',
	le: '≤',
	lpar: '(',
	lsqb: '[',
	lsquo: '‘',
	lt: '<',
	mdash: '\u2014',
	micro: 'µ',
	middot: '·',
	minus: '\u2212',
	nbsp: ' ',
	ndash: '\u2013',
	ne: '≠',
	num: '#',
	oslash: 'ø',
	quot: '"',
	raquo: '»',
	rarr: '→',
	rbrace: '}',
	rcub: '}',
	rdquo: '”',
	reg: '®',
	rpar: ')',
	rsqb: ']',
	rsquo: '’',
	sect: '§',
	shy: '',
	sup1: '¹',
	sup2: '²',
	szlig: 'ß',
	thinsp: ' ',
	times: '×',
	trade: '™',
	vert: '|',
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
			const [, letter, accent] = ACCENTED.exec(name) ?? [];

			if (letter) {
				return `${letter}${ACCENTS[accent]}`.normalize('NFC');
			}

			return Object.hasOwn(NAMED, name) ? NAMED[name] : whole;
		}

		const code = number ? Number(number) : Number.parseInt(hex, 16);

		return code <= LAST_CHARACTER ? String.fromCodePoint(code) : whole;
	});
