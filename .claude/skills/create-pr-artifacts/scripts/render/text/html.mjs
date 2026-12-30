// Writes text, counts, addresses and handlers into HTML.
import { MARKER } from '../../lib/core/text/markers.mjs';
import { renderChip } from '../colours/chip.mjs';

/** Least height of a control on a touch screen in pixels. */
export const LEAST_TOUCH = 44;

/** Escapes a value for HTML text and quoted attributes. */
export function escapeHtml(value) {
	return String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/**
 * Escapes text and shows each part between backticks as code. The mark of a source outside of code becomes a place that
 * `numberSources` fills with a number.
 *
 * @param {string} text The text.
 * @returns {string} HTML.
 */
export function inlineCode(text) {
	return String(text ?? '')
		.split(/(`[^`]+`)/)
		.map((part, index) =>
			index % 2 === 1
				? `<code translate="no">${escapeHtml(part.slice(1, -1))}</code>`
				: escapeHtml(part).replace(MARKER, '<sup data-cite="$1"></sup>'),
		)
		.join('');
}

/** The mark of synthetic data, which stands beside every place that shows some. */
export const SYNTHETIC = renderChip('made', 'Synthetic data');

/**
 * Returns the attributes of an area that can scroll, with which the keyboard reaches it in every browser.
 *
 * @param {string} name What a screen reader calls it.
 * @returns {string} The attributes, with a space before them.
 */
export const scrollable = (name) => ` tabindex="0" role="region" aria-label="${escapeHtml(name)}"`;

/**
 * Marks what is synthetic right where it is shown, so that nobody takes it for data of a real person or system.
 *
 * @param {string} about What is synthetic, with code in backticks.
 * @returns {string} HTML.
 */
export function renderSynthetic(about) {
	return `<p class="synthetic">${SYNTHETIC} <span>${inlineCode(about)}</span></p>`;
}

/**
 * Returns a text whose first letter is a capital.
 *
 * @param {string} text The text.
 * @returns {string} The text.
 */
export const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Returns a count with its noun, for example `1 file` or `2 files`. */
export function plural(count, noun) {
	return `${count.toLocaleString('en-CA')} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * Returns the address of a file, or of some of its lines, at a commit.
 *
 * @param {string} repo `owner/name`.
 * @param {string} sha Commit SHA.
 * @param {string} path Path in the repository.
 * @param {[number, number]} [lines] First and last line.
 * @returns {string} A GitHub address.
 */
export function fileUrl(repo, sha, path, lines) {
	const encoded = path.split('/').map(encodeURIComponent).join('/');

	return `https://github.com/${repo}/blob/${sha}/${encoded}${lines ? `#L${lines[0]}-L${lines[1]}` : ''}`;
}

/**
 * Returns the value of an attribute that runs functions in the page, without the comments and indentation of their source.
 *
 * @param {...((event: Event) => void)} functions Functions that use nothing from outside themselves.
 * @returns {string} An escaped attribute value.
 */
export function handler(...functions) {
	const source = functions.map((run) => `(${run})(event)`).join(';');

	return escapeHtml(source.replace(/^\s*\/\/.*\n/gm, '').replace(/^\s+/gm, ''));
}
