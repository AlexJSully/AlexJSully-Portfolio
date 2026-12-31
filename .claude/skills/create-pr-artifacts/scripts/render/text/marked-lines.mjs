// Shows lines of code before and after as one short edit, with a sign on each line that goes or comes and a mark on the
// words that differ where most of them stay.
import { markSamples } from '../diagram/sample.mjs';
import { dedent, holdCode } from './code.mjs';
import { escapeHtml, plural, scrollable } from './html.mjs';

/** Style of an edit. The signs are not selected with the lines, so that a reader copies code alone. */
export const LINES_STYLE = `
.lines{display:grid;grid-template-columns:minmax(max-content,1fr);margin:0;overflow-x:auto;border:1px solid var(--line);border-radius:6px;background:var(--inset);white-space:pre;font-size:13px;line-height:1.55}
.lines div{padding:2px 10px 2px 28px;text-indent:-18px}
.lines div:first-child{padding-top:6px}.lines div:last-child{padding-bottom:6px}
.lines div::before{content:attr(data-sign);display:inline-block;width:18px;text-indent:0;font-weight:700}
.lines .was{background:var(--removed-bg)}.lines .now{background:var(--new-bg)}
.lines .was::before{color:var(--removed)}.lines .now::before{color:var(--new)}
.lines mark{padding:1px 0;border-radius:3px;color:inherit}
.lines .was mark{background:var(--removed-mark)}.lines .now mark{background:var(--new-mark)}
.lines .look{background:var(--changed-bg)}.lines .look::before{color:var(--changed)}.lines .look mark{background:var(--card)}
@media (forced-colors:active){.lines .look mark{outline:1px solid}}
`;

/** The most lines of a text that a page shows around the line that it points at, and how many of them stand above. */
const MOST_AROUND = 24;
const MOST_ABOVE = 8;

/** The least share of the words of both versions that stays, for a reader to follow the marks on the others. */
const LEAST_KEPT = 0.5;

/** How a line is shown: its class, its sign, and what a screen reader says before it. */
const SIDES = {
	removed: { name: 'was', sign: '−', said: 'Before: ' },
	added: { name: 'now', sign: '+', said: 'After: ' },
	kept: { name: 'same', sign: ' ', said: '' },
	look: { name: 'look', sign: '›', said: 'The line that matters: ' },
};

/** Splits a text into words, signs, and the space between them. */
const wordsOf = (text) => text.match(/\w+|\s+|[^\w\s]/gu) ?? [];

/**
 * Finds the words of two texts that differ.
 *
 * @param {string} before The text before.
 * @param {string} after The text after.
 * @returns {{ before: { text: string, isChanged: boolean }[], after: { text: string, isChanged: boolean }[] }} Both in parts.
 */
export function compareWords(before, after) {
	const marked = markSamples(wordsOf(before), wordsOf(after));
	const [was, now] = marked.map((words) => {
		const parts = [];

		for (const { text, change } of words) {
			const last = parts.at(-1);

			if (last?.isChanged === Boolean(change)) {
				last.text += text;
			} else {
				parts.push({ text, isChanged: Boolean(change) });
			}
		}

		return parts;
	});

	return { before: was, after: now };
}

/** Joins the lines of both versions into one list, in which what goes stands above what comes in its place. */
function joinLines(before, after) {
	const [older, newer] = markSamples(before, after);
	const blocks = [];

	while (older.length + newer.length > 0) {
		const until = (lines) => {
			const kept = lines.findIndex(({ change }) => !change);

			return lines.splice(0, kept === -1 ? lines.length : kept).map(({ text }) => text);
		};

		blocks.push({ removed: until(older), added: until(newer) });

		if (older.length > 0) {
			blocks.push({ kept: [older.shift().text] });
			newer.shift();
		}
	}

	return blocks;
}

/** Marks a piece of a line, without the space around it. */
function mark(piece) {
	const [, start, middle, end] = /^(\s*)(.*?)(\s*)$/s.exec(piece);

	return middle ? `${start}<mark>${escapeHtml(middle)}</mark>${end}` : piece;
}

/** Writes words as HTML lines, with a mark on each part that differs. */
function markWords(parts) {
	return parts
		.map(({ text, isChanged }) => (isChanged ? text.split('\n').map(mark).join('\n') : escapeHtml(text)))
		.join('')
		.split('\n');
}

/** Counts the words in some parts of a text. */
const countWords = (parts) => parts.reduce((sum, { text }) => sum + (text.match(/[\p{L}\p{N}_]+/gu)?.length ?? 0), 0);

/** Returns the lines that go and that come in one place as HTML, without marks where most of their words differ. */
function writeBlock({ removed, added }) {
	const { before, after } = compareWords(removed.join('\n'), added.join('\n'));
	const parts = [...before, ...after];
	const kept = countWords(parts.filter(({ isChanged }) => !isChanged));
	const isAlike = kept > 0 && kept >= countWords(parts) * LEAST_KEPT;

	return isAlike
		? { removed: markWords(before), added: markWords(after) }
		: { removed: removed.map(escapeHtml), added: added.map(escapeHtml) };
}

/**
 * Returns what gives each next line of one version its place, from which its words get their colours.
 *
 * @param {string[]} lines The lines of the version.
 * @param {import('./code.mjs').CodePlace} [place] Where the first of them is from. Text that is not code has none.
 * @returns {(lines: string[]) => string[]} Takes the next lines as HTML.
 */
function placeLines(lines, place) {
	const { path, side, line = 1 } = place ?? {};
	const within = side ? undefined : lines.join('\n');
	let next = line;

	return (some) =>
		some.map((html) => {
			const held = path ? holdCode({ path, side, line: next, within }, html) : html;

			next += 1;

			return held;
		});
}

/** Splits both versions into lines without the indentation that all of them share. */
function dedentBoth(before, after) {
	const [older, newer] = [linesOf(before), linesOf(after)];
	const lines = dedent([...older, ...newer]);

	return [lines.slice(0, older.length), lines.slice(older.length)];
}

/** Writes lines of one side as HTML, each with its sign and what a screen reader says. */
function writeLines(side, lines) {
	const { name, sign, said } = SIDES[side];
	const spoken = said && `<span class="sr">${said}</span>`;

	return lines.map((line) => `<div class="${name}" data-sign="${sign}">${spoken}${line}</div>`).join('');
}

/** Returns the lines of a text, of which an empty one has none. */
const linesOf = (text) => (text ? text.split('\n') : []);

/** Puts lines into a block that scrolls sideways. */
const wrapLines = (rows, name) => `<pre class="lines" translate="no"${scrollable(name)}>${rows}</pre>`;

/**
 * Where the lines of each version are from, when they are code.
 *
 * @typedef {{ before?: import('./code.mjs').CodePlace, after?: import('./code.mjs').CodePlace }} Places
 */

/**
 * Renders two texts as two blocks to stand beside each other, with the lines that differ marked in each.
 *
 * @param {string} before The text before.
 * @param {string} after The text after.
 * @param {Places & { name?: string }} [places] What they are, and what a screen reader calls both, after which side it is.
 * @returns {{ before: string, after: string }} HTML of each.
 */
export function renderBeside(before, after, { name, ...places } = {}) {
	const [older, newer] = dedentBoth(before, after);
	const [placeOld, placeNew] = [placeLines(older, places.before), placeLines(newer, places.after)];
	const sides = { before: '', after: '' };

	for (const { kept, ...block } of joinLines(older, newer)) {
		const { removed, added } = kept
			? { removed: kept.map(escapeHtml), added: kept.map(escapeHtml) }
			: writeBlock(block);

		sides.before += writeLines(kept ? 'kept' : 'removed', placeOld(removed));
		sides.after += writeLines(kept ? 'kept' : 'added', placeNew(added));
	}

	const nameOf = (side) => (name ? `${side}: ${name}` : side);

	return { before: wrapLines(sides.before, nameOf('Before')), after: wrapLines(sides.after, nameOf('After')) };
}

/**
 * Renders lines of code before and after as one edit.
 *
 * @param {string} [before] The lines before. Something new has none.
 * @param {string} [after] The lines after. Something that goes has none.
 * @param {Places & { name?: string }} [places] Where they are from, and what a screen reader calls the block, which no
 *     other block on the page is called.
 * @returns {string} HTML.
 */
export function renderEdit(before, after, { name = 'Code before and after', ...places } = {}) {
	const [older, newer] = dedentBoth(before, after);
	const [placeOld, placeNew] = [placeLines(older, places.before), placeLines(newer, places.after)];
	const rows = joinLines(older, newer).map(({ kept, ...block }) => {
		if (kept) {
			const lines = kept.map(escapeHtml);

			// The line is in both versions, so both go on to their next one.
			placeOld(lines);

			return writeLines('kept', placeNew(lines));
		}

		const { removed, added } = writeBlock(block);

		return writeLines('removed', placeOld(removed)) + writeLines('added', placeNew(added));
	});

	return wrapLines(rows.join(''), name);
}

/**
 * Renders the lines of a text around some words in it, with a mark on those and on each line that holds them.
 *
 * @param {string} text The text.
 * @param {string} words The words, which stand in one line or more.
 * @param {{ name: string, place?: import('./code.mjs').CodePlace }} about What a screen reader calls the block, and the
 *     place whose ending tells the language.
 * @returns {string} HTML.
 */
export function renderAround(text, words, { name, place }) {
	const lines = linesOf(text.replace(/\n+$/, ''));
	const first = lines.findIndex((line) => line.includes(words));
	const from = lines.length > MOST_AROUND ? Math.max(0, Math.min(first - MOST_ABOVE, lines.length - MOST_AROUND)) : 0;
	const shown = lines.slice(from, from + MOST_AROUND);
	const below = lines.length - from - shown.length;
	const colour = placeLines(lines, place && { ...place, line: from + 1 });
	const rows = shown.map((line) => {
		const isLook = line.includes(words);
		const html = isLook
			? line
					.split(words)
					.map(escapeHtml)
					.join(`<mark>${escapeHtml(words)}</mark>`)
			: escapeHtml(line);

		return writeLines(isLook ? 'look' : 'kept', colour([html]));
	});
	const more = (count, where) => (count > 0 ? writeLines('kept', [`… ${plural(count, 'line')} ${where}`]) : '');

	return wrapLines(`${more(from, 'above')}${rows.join('')}${more(below, 'below')}`, name);
}

/**
 * Returns the place of a text that a program sent, received or printed, whose words have colours when it starts like JSON.
 *
 * @param {string} [text] The text.
 * @returns {import('./code.mjs').CodePlace | undefined} The place, or nothing for any other text.
 */
export const placeOfText = (text = '') => (/^\s*[[{]/.test(text) ? { path: 'text.json' } : undefined);
