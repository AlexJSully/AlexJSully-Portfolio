// Shows lines of code before and after as one short edit, with a sign on each line that goes or comes and a mark on the
// words that differ.
import { markSamples } from './diagram/sample.mjs';
import { escapeHtml } from './page.mjs';

/** Style of an edit. The signs are not selected with the lines, so that a reader copies code alone. */
export const LINES_STYLE = `
.lines{margin:0;overflow:hidden;border:1px solid var(--line);border-radius:6px;background:var(--inset);white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.55}
.lines div{padding:2px 10px 2px 28px;text-indent:-18px}
.lines div:first-child{padding-top:6px}.lines div:last-child{padding-bottom:6px}
.lines div::before{content:attr(data-sign);display:inline-block;width:18px;text-indent:0;font-weight:700}
.lines .was{background:var(--red-bg)}.lines .now{background:var(--green-bg)}
.lines .was::before{color:var(--red)}.lines .now::before{color:var(--green)}
.lines mark{color:inherit;font-weight:700;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px;background:none}
.lines .was mark{text-decoration-color:var(--red)}.lines .now mark{text-decoration-color:var(--green)}
`;

/** How a line is shown: its class, its sign, and what a screen reader says before it. */
const SIDES = {
	removed: { name: 'was', sign: '−', said: 'Before: ' },
	added: { name: 'now', sign: '+', said: 'After: ' },
	kept: { name: 'same', sign: ' ', said: '' },
};

/** Splits a text into words, signs, and the space between them. */
const wordsOf = (text) => text.match(/\w+|\s+|[^\w\s]/g) ?? [];

/**
 * Finds the words of two texts that differ.
 *
 * @param {string} before The text before.
 * @param {string} after The text after.
 * @returns {{ before: { text: string, isChanged: boolean }[], after: { text: string, isChanged: boolean }[] }} Both in parts.
 */
export function compareWords(before, after) {
	const marked = markSamples([{ sample: wordsOf(before) }, { sample: wordsOf(after) }]);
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
	const [older, newer] = markSamples([{ sample: before }, { sample: after }]);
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

/** Returns the lines that go and that come in one place as HTML. Lines that share no word carry no marks. */
function writeBlock({ removed, added }) {
	const { before, after } = compareWords(removed.join('\n'), added.join('\n'));
	const isAlike = before.some(({ text, isChanged }) => !isChanged && /\w/.test(text));

	return isAlike
		? { removed: markWords(before), added: markWords(after) }
		: { removed: removed.map(escapeHtml), added: added.map(escapeHtml) };
}

/** Writes lines of one side as HTML, each with its sign and what a screen reader says. */
function writeLines(side, lines) {
	const { name, sign, said } = SIDES[side];
	const spoken = said && `<span class="sr">${said}</span>`;

	return lines.map((line) => `<div class="${name}" data-sign="${sign}">${spoken}${line}</div>`).join('');
}

/** Returns the lines of a text, of which an empty one has none. */
const linesOf = (text) => (text ? text.split('\n') : []);

/** Returns the lines that go and that come in one place, with a mark on their words where both sides have some. */
const markBlock = ({ removed, added }) =>
	removed.length > 0 && added.length > 0
		? writeBlock({ removed, added })
		: { removed: removed.map(escapeHtml), added: added.map(escapeHtml) };

/**
 * Renders two texts as two blocks to stand beside each other, with the lines that differ marked in each.
 *
 * @param {string} before The text before.
 * @param {string} after The text after.
 * @returns {{ before: string, after: string }} HTML of each.
 */
export function renderBeside(before, after) {
	const sides = { before: '', after: '' };

	for (const { kept, ...block } of joinLines(linesOf(before), linesOf(after))) {
		const { removed, added } = kept ? {} : markBlock(block);
		const same = kept && writeLines('kept', kept.map(escapeHtml));

		sides.before += same ?? writeLines('removed', removed);
		sides.after += same ?? writeLines('added', added);
	}

	const wrap = (rows) => `<pre class="lines" translate="no">${rows}</pre>`;

	return { before: wrap(sides.before), after: wrap(sides.after) };
}

/**
 * Renders lines of code before and after as one edit.
 *
 * @param {string} [before] The lines before. Something new has none.
 * @param {string} [after] The lines after. Something that goes has none.
 * @returns {string} HTML.
 */
export function renderEdit(before, after) {
	const rows = joinLines(linesOf(before), linesOf(after)).map(({ kept, ...block }) => {
		if (kept) {
			return writeLines('kept', kept.map(escapeHtml));
		}

		const { removed, added } = markBlock(block);

		return writeLines('removed', removed) + writeLines('added', added);
	});

	return `<pre class="lines" translate="no">${rows.join('')}</pre>`;
}
