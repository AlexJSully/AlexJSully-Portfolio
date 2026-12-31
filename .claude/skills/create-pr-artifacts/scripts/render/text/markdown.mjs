// Writes text, folded files and sources as Markdown, in which a reader of GitHub finds no script and no dialog.
import { MARKER } from '../../lib/core/text/markers.mjs';
import { escapeHtml } from './html.mjs';
import { isOutside } from './link.mjs';

/** Text between two single backticks, a web address, or a name that GitHub would notify. */
const SHOWN_AS_CODE = /((?<!`)`[^`]+`(?!`)|(?:https?:\/\/|www\.)[^\s`]+|(?<!\w)@[\w@/-]+)/i;

/**
 * Puts text on one line and escapes the characters that Markdown or HTML would read as markup. Code stays code, and
 * an address or an `@name` becomes code, so that GitHub neither links to it nor notifies anyone.
 *
 * @param {string} text The text.
 * @returns {string} Markdown.
 */
export function escapeMarkdown(text) {
	return text
		.replace(/\s+/g, ' ')
		.split(SHOWN_AS_CODE)
		.map((part, index, parts) => {
			if (index % 2 === 0) {
				// Two parts of code in a row need a space, because their backticks would join.
				return part === '' && index > 0 && index < parts.length - 1
					? ' '
					: part.replace(/[\\`*_~[\]<>#|&]/g, '\\$&');
			}

			return part.startsWith('`') ? part : `\`${part}\``;
		})
		.join('');
}

/** Returns backticks that no run of them in a text is as long as, and at least some. */
function marksAround(text, least) {
	const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));

	return '`'.repeat(Math.max(least, longest + 1));
}

/** Writes a line of code between backticks. */
function codeSpan(line) {
	const marks = marksAround(line, 2);

	return `${marks} ${line.trim()} ${marks}`;
}

/**
 * Puts text into a fence that is longer than any run of backticks in it, so that nothing ends it early.
 *
 * @param {string} text The text.
 * @param {string} [language] Its language.
 * @returns {string} Markdown.
 */
export function fence(text, language = '') {
	const marks = marksAround(text, 3);

	return `${marks}${language}\n${text.trimEnd()}\n${marks}`;
}

/**
 * Folds Markdown under a line that opens it.
 *
 * @param {string} title The line, as plain text.
 * @param {string} markdown What it holds.
 * @returns {string} Markdown.
 */
export const fold = (title, markdown) =>
	`<details><summary>${escapeHtml(title)}</summary>\n\n${markdown}\n\n</details>`;

/**
 * Numbers the sources of a text in the order in which it names them.
 *
 * @param {{ repo: string }} pr The repository of the pull request.
 * @param {Record<string, import('../page/sources.mjs').Source>} [sources] The sources by name.
 * @returns {{ cite: (text: string) => string, list: () => string[], cited: () => string[] }} `cite` escapes a text and turns
 *     the mark of each source into a number that leads to it. `list` returns the sources that were named, one line each, and
 *     `cited` their names.
 */
export function createCitations({ repo }, sources = {}) {
	const numbers = new Map();
	const isLinked = ({ url }) => url && !isOutside(url, repo);
	const number = (id) => {
		if (!numbers.has(id)) {
			numbers.set(id, numbers.size + 1);
		}

		return numbers.get(id);
	};
	const mark = (id) => {
		const place = number(id);

		return `<sup>${isLinked(sources[id]) ? `[${place}](${sources[id].url})` : place}</sup>`;
	};
	const describe = ({ kind, name, url, quote, about }) => {
		const named = url ? `[${escapeMarkdown(name)}](${url})` : escapeMarkdown(name);
		const outside = url && isOutside(url, repo) ? ' (external: not checked, and may be dangerous)' : '';
		const words = quote
			? `: ${kind === 'code' ? quote.split('\n').map(codeSpan).join(' ') : `"${escapeMarkdown(quote)}"`}`
			: '';

		return `${named}${outside}${about ? `. ${escapeMarkdown(words ? about.replace(/\.$/, '') : about)}` : ''}${words}`;
	};

	return {
		cite: (text) =>
			text
				.split(/(`[^`]+`)/)
				.map((part, index) =>
					index % 2 === 1
						? part
						: part.replace(MARKER, (whole, id) =>
								Object.hasOwn(sources, id) ? `\u0000${id}\u0000` : whole,
							),
				)
				.join('')
				.split('\u0000')
				.map((part, index) => (index % 2 === 1 ? mark(part) : escapeMarkdown(part)))
				.join(''),
		list: () => [...numbers.keys()].map((id) => describe(sources[id])),
		cited: () => [...numbers.keys()],
	};
}
