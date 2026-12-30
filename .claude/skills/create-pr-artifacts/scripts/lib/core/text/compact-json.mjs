// Lays out JSON for a reader: each field on a line of its own, and what is short on one line.

/** The parts that JSON consists of: a string, a sign, or a number or word. */
const TOKEN = /"(?:[^"\\]|\\.)*"|[[\]{}:,]|[^\s[\]{}:,"]+/g;

/** The sign that closes each list and object. */
const CLOSES = { '[': ']', '{': '}' };

/** Returns whether a text is JSON. */
function isJson(text) {
	try {
		JSON.parse(text);

		return true;
	} catch (error) {
		if (error instanceof SyntaxError) {
			return false;
		}

		throw error;
	}
}

/** Reads the value that the next tokens hold: a text as it is written, or a list or object with its items. */
function readValue(tokens, at = { next: 0 }) {
	const take = () => tokens[at.next++];
	const open = take();

	if (!CLOSES[open]) {
		return { text: open };
	}

	const items = [];

	while (tokens[at.next] !== CLOSES[open]) {
		if (tokens[at.next] === ',') {
			take();
		}

		let name = '';

		if (open === '{') {
			name = `${take()}: `;
			take();
		}

		items.push({ name, value: readValue(tokens, at) });
	}

	take();

	return { open, close: CLOSES[open], items };
}

/** Writes a value on one line. */
function writeShort({ text, open, close, items }) {
	if (!open) {
		return text;
	}

	const written = items.map(({ name, value }) => name + writeShort(value)).join(', ');

	return open === '{' && written ? `{ ${written} }` : `${open}${written}${close}`;
}

/** Writes a value on as few lines as its width allows, and the outermost one with a line for each item. */
function write(value, width, { indent = '', before = '', after = '', isOutermost = false } = {}) {
	const short = `${indent}${before}${writeShort(value)}${after}`;

	if (!value.items?.length || (!isOutermost && short.length <= width)) {
		return [short];
	}

	const inside = value.items.flatMap((item, index) =>
		write(item.value, width, {
			indent: `${indent}  `,
			before: item.name,
			after: index < value.items.length - 1 ? ',' : '',
		}),
	);

	return [`${indent}${before}${value.open}`, ...inside, `${indent}${value.close}${after}`];
}

/**
 * Lays out JSON with a list or an object on one line where it fits there. Every value stays as it is written, because a
 * number such as `1.50` would lose a digit if it was read and written again.
 *
 * @param {string} text The JSON.
 * @param {number} width The most characters in a line that holds a list or an object.
 * @returns {string[] | null} Its lines, or `null` for a text that is no JSON.
 */
export function layOutJson(text, width) {
	return isJson(text) ? write(readValue(text.match(TOKEN)), width, { isOutermost: true }) : null;
}
