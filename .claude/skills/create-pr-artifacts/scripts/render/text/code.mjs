// Shows code: with the indentation that its lines share taken away, and with the colours of its words, which `build`
// finds and keeps in the record. The page itself holds coloured text and no program that colours it.
import { createHash } from 'node:crypto';
import { SYNTAX_KINDS } from '../colours/group-colours.mjs';
import { escapeHtml } from './html.mjs';

/**
 * Where code is from, which decides its language and its colours.
 *
 * @typedef {object} CodePlace
 * @property {string} path A path or a file name, whose ending tells the language.
 * @property {'base' | 'head'} [side] The commit, for lines of a file. Without it, the code stands on its own.
 * @property {number} [line] The number of its first line in that file, or in `within`.
 * @property {string} [within] The code that it is a line of, when that is not a file.
 */

/**
 * Code that a page shows and that could have colours.
 *
 * @typedef {CodePlace & { key: string, text: string }} Wanted
 */

/** Class of each kind of word. */
const CLASSES = Object.fromEntries(SYNTAX_KINDS.map((kind) => [kind, `hl-${kind.slice(0, 2)}`]));

/** Style of highlighted code. */
export const CODE_STYLE = `${SYNTAX_KINDS.map((kind) => `.${CLASSES[kind]}{color:var(--syntax-${kind})}`).join('')}\n`;

/** What holds code until its words have their colours. */
const HELD = /<hl path="([^"]*)" side="([^"]*)" line="(\d*)" within="([^"]*)">([\s\S]*?)<\/hl>/g;

/** The characters that `escapeHtml` writes in another way. */
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

/** Returns the text that a piece of HTML shows. */
const textOf = (html) =>
	html.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);

/**
 * Marks HTML as code from a place, so that `colourCode` finds it.
 *
 * @param {CodePlace} place Where it is from.
 * @param {string} html The code, as HTML, which can hold marks of its own.
 * @returns {string} HTML for a page.
 */
export const holdCode = ({ path, side = '', line = '', within = '' }, html) =>
	`<hl path="${escapeHtml(path)}" side="${side}" line="${line}" within="${escapeHtml(within)}">${html}</hl>`;

/** Returns what identifies a piece of code with its place. */
const keyOf = (parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);

/**
 * Gives the words of code their colours. A mark inside of the code, such as one of a changed word, stays around them.
 *
 * @param {string} html The code, as HTML.
 * @param {string} words Each coloured word as `start+length` and the position of its kind, in the order of the text.
 * @returns {string} HTML with the same text.
 */
function weave(html, words) {
	const spans = words.split(' ').map((word) => {
		const [, start, length, kind] = /^(\d+)\+(\d+)([a-z]+)$/.exec(word);

		return { start: Number(start), end: Number(start) + Number(length), kind };
	});
	let place = 0;
	let next = 0;

	return html
		.split(/(<[^>]*>)/)
		.map((part) => {
			if (part.startsWith('<')) {
				return part;
			}

			const letters = part.match(/&(?:amp|lt|gt|quot|#39);|[\s\S]/g) ?? [];
			let written = '';
			let opened = null;

			for (const letter of letters) {
				while (spans[next] && spans[next].end <= place) {
					next += 1;
				}

				const span = spans[next]?.start <= place ? spans[next] : null;

				if (span !== opened) {
					written += `${opened ? '</span>' : ''}${span ? `<span class="${CLASSES[span.kind]}">` : ''}`;
					opened = span;
				}

				written += letter;
				place += letter.length > 1 && letter.startsWith('&') ? 1 : letter.length;
			}

			return `${written}${opened ? '</span>' : ''}`;
		})
		.join('');
}

/**
 * Gives all code of a page its colours, and leaves code without any as it is.
 *
 * @param {string} html The page, with what `holdCode` marked.
 * @param {Record<string, string>} [syntax] The coloured words of each piece of code, by its key.
 * @param {Wanted[]} [wanted] Takes what could have colours.
 * @returns {string} The page.
 */
export function colourCode(html, syntax = {}, wanted = []) {
	return html.replace(HELD, (_, path, side, line, within, code) => {
		const text = textOf(code);
		const key = keyOf([path, side, line, within, text]);

		wanted.push({
			key,
			path: textOf(path),
			text,
			...(side ? { side } : {}),
			...(line ? { line: Number(line) } : {}),
			...(within ? { within: textOf(within) } : {}),
		});

		return syntax[key] ? weave(code, syntax[key]) : code;
	});
}

/**
 * Turns the tabs at the start of lines into four spaces each, and takes away what all lines are indented by.
 *
 * @param {string[]} lines The lines.
 * @returns {string[]} As many lines.
 */
export function dedent(lines) {
	const spaced = lines.map((line) => line.replace(/^[\t ]+/, (space) => space.replaceAll('\t', '    ')));
	const shared = Math.min(...spaced.filter((line) => line.trim()).map((line) => /^ */.exec(line)[0].length));

	return Number.isFinite(shared) ? spaced.map((line) => line.slice(shared)) : spaced;
}
