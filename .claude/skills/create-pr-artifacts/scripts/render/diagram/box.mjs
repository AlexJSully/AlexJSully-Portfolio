// Draws a box of a diagram: its shape, its text, and the data in it.
import { withoutBackticks } from '../../lib/core/text/code-span.mjs';
import { roomOf } from '../../lib/core/text/text-room.mjs';
import { escapeHtml } from '../text/html.mjs';
import { shortenSample, signLine } from './sample.mjs';
import { LINE, drawShape, round, sizeOfShape, textAreaOf } from './shapes.mjs';

/** About how wide a small letter of each style is, in pixels. */
const CHAR_WIDTH = { end: 8.2, name: 7.4, what: 6.8, differs: 7.3, mark: 7.5, data: 7.9 };

/** The least width of the text in a box, in pixels. */
const TEXT_WIDTH = 156;

/** What each kind is called in the legend. `context` boxes carry no mark. */
export const KIND_NAMES = {
	new: 'Added by this PR',
	changed: 'Changed by this PR',
	affected: 'Same code, other result',
	removed: 'Removed by this PR',
	context: 'Not changed',
};

/** What stands above the name of the box where data enters a flow, and of the one where its result comes out. */
const END_NAMES = { start: '▶ Start', end: '■ End' };

/** Returns the words that say how the pull request affects a box. */
export const markOf = ({ kind, mark }) => mark ?? KIND_NAMES[kind];

/**
 * Returns whether a version of a box says how the pull request affects it. A box that both sides have says so only after the
 * change, because nothing has happened to it before.
 *
 * @param {(import('./diagram.mjs').DiagramNode | null)[]} faces Every version of the box.
 * @param {number} version Position of the version.
 * @returns {boolean} Whether it does.
 */
export function saysKind(faces, version) {
	const { kind } = faces[version];

	return kind !== 'context' && !(['changed', 'affected'].includes(kind) && faces[version + 1]);
}

/** Style of the boxes. */
export const BOX_STYLE = `
.box text{fill:var(--fg)}
.box .name{font-weight:650}
.box .end{fill:var(--accent);font-size:13px;font-weight:700}
.box .what{fill:var(--muted);font-size:13px}
.box .differs{font-size:13px;font-weight:650}
.box .mark{font-size:13px;font-weight:700}
.box .data{font:13px ui-monospace,SFMono-Regular,Consolas,monospace}
.box .data--added{fill:var(--new);font-weight:700}
.box .data--removed,.box .data--left{fill:var(--removed);font-weight:700}
.box .data--new{fill:var(--new);font-weight:700}
.box .data--altered{fill:var(--changed);font-weight:700}
.box .data--refused{fill:var(--worse);font-weight:700}
.box .data--passed{font-weight:700}
.box .paper{fill:var(--inset);stroke:none}
.box--new :is(.outline,.stroke){stroke:var(--new)}
.box--new .outline{fill:var(--new-bg);stroke-width:1.5}
.box--new .mark{fill:var(--new)}
.box--changed :is(.outline,.stroke){stroke:var(--changed)}
.box--changed .outline{fill:var(--changed-bg);stroke-width:1.5}
.box--changed .mark{fill:var(--changed)}
.box--affected :is(.outline,.stroke){stroke:var(--changed)}
.box--affected .outline{stroke-width:2.5}
.box--affected .mark{fill:var(--changed)}
.box--removed :is(.outline,.stroke){stroke:var(--removed)}
.box--removed .outline{fill:var(--removed-bg);stroke-width:1.5;stroke-dasharray:5 3}
.box--removed .mark{fill:var(--removed)}
.box--new .what,.box--changed .what,.box--affected .what,.box--removed .what{fill:var(--fg)}
`;

/** Splits a word longer than `width`, after a separator or before a capital where it has one. */
function splitWord(word, width) {
	if (roomOf(word) <= width) {
		return [word];
	}

	const fits = (index) => roomOf(word.slice(0, index)) <= width;
	const breaks = [...word.matchAll(/[/_.:-](?=.)|[a-z0-9](?=[A-Z])/g)].map(({ index }) => index + 1);
	const characters = [...word.matchAll(/./gsu)].map(({ index }) => index).slice(1);
	const at = breaks.findLast(fits) ?? characters.findLast(fits);

	return [word.slice(0, at), ...splitWord(word.slice(at), width)];
}

/**
 * Fills lines with words, one after another. A word that is longer than a line has one of its own.
 *
 * @param {string[]} words The words.
 * @param {number} width The most small letters that fit in a line.
 * @param {{ isMonospace?: boolean }} [font] The font.
 * @returns {string[]} The lines.
 */
export function fillLines(words, width, font) {
	const lines = [''];

	for (const word of words) {
		const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;

		if (roomOf(joined, font) <= width) {
			lines[lines.length - 1] = joined;
		} else {
			lines.push(word);
		}
	}

	return lines;
}

/**
 * Breaks text into the lines that a picture shows, splitting a word that is longer than one. Backticks are left out.
 *
 * @param {string} text The text.
 * @param {number} width The most small letters that fit in a line.
 * @returns {string[]} The lines.
 */
export function wrap(text, width) {
	const words = withoutBackticks(text)
		.split(/\s+/)
		.flatMap((part) => splitWord(part, width));

	return fillLines(words, width);
}

/** Returns about how wide a line of a style is, in pixels. */
const widthOfLine = (style, line) => roomOf(line, { isMonospace: style === 'data' }) * CHAR_WIDTH[style];

/** Returns the width of the text of a box, in which its longest line of a sample fits. Every version has the same one. */
function textWidthOf(faces) {
	const widest = Math.max(
		0,
		...faces
			.flatMap((face) => shortenSample(face?.marks))
			.map((line) => Math.ceil(widthOfLine('data', signLine(line)))),
	);

	return Math.max(TEXT_WIDTH, widest);
}

/**
 * Returns the lines of text in one version of a box, each with its style, and with its change in a sample. A sample
 * takes as many lines as the longer version of it, so that the mark below it stays in place.
 */
function rowsOf(faces, version) {
	const face = faces[version];
	const width = textWidthOf(faces);
	const linesOf = (style, text) => wrap(text, Math.floor(width / CHAR_WIDTH[style])).map((line) => [style, line]);
	const samples = faces.map((other) => shortenSample(other?.marks));
	const sample = samples[version];
	const length = Math.max(...samples.map((lines) => lines.length));
	// A decision holds no sample, and has no room for one.
	const padding = face.shape === 'decision' ? 0 : length - sample.length;
	const differs = faces.length > 1 && faces.every(Boolean) && faces.some(({ detail }) => detail !== face.detail);
	const marked = face.kind === 'context' ? [] : linesOf('mark', markOf(face));

	return [
		...(face.end ? [['end', END_NAMES[face.end]]] : []),
		...linesOf('name', face.label),
		...(face.detail ? linesOf(differs ? 'differs' : 'what', face.detail) : []),
		// A space at the start of a line is dropped from SVG text, and a no-break space is not.
		...sample.map((line) => ['data', signLine(line).replaceAll(' ', '\u00a0'), line.change ?? line.is]),
		...Array(padding).fill(['data', '']),
		// A version that says nothing of its kind keeps the room for it, so that its text is where the other version has it.
		...marked.map(([style, line]) => [style, saysKind(faces, version) ? line : '']),
	];
}

/**
 * Returns the size of a box, which has room for every version of it.
 *
 * @param {{ faces: (import('./diagram.mjs').DiagramNode | null)[] }} node The box.
 * @returns {{ width: number, height: number }} The size in pixels.
 */
export function sizeOfBox({ faces }) {
	const sizes = faces.flatMap((face, version) => {
		if (!face) {
			return [];
		}

		const widths = rowsOf(faces, version).map(([style, line]) => widthOfLine(style, line));

		return [sizeOfShape(face.shape, textWidthOf(faces), widths)];
	});

	return {
		width: Math.max(...sizes.map(({ width }) => width)),
		height: Math.max(...sizes.map(({ height }) => height)),
	};
}

/** Draws the sheet that the lines of a sample are on. */
function drawPaper(rows, { x, y }, width) {
	const first = rows.findIndex(([style]) => style === 'data');
	const count = rows.filter(([style]) => style === 'data').length;

	return count > 0
		? `<rect class="paper" x="${round(x - 4)}" y="${round(y + first * LINE + 1)}" width="${width + 8}" height="${count * LINE}" rx="3"/>`
		: '';
}

/**
 * Draws one version of a box.
 *
 * @param {{ faces: (import('./diagram.mjs').DiagramNode | null)[] }} node The box.
 * @param {number} version Position of the version.
 * @param {{ x: number, y: number, width: number, height: number }} cell Its middle and its size.
 * @param {{ index: number, attributes: string }} options Its position among the boxes, and attributes for its group.
 * @returns {string} SVG.
 */
export function drawBox({ faces }, version, cell, { index, attributes }) {
	const { kind, shape } = faces[version];
	const rows = rowsOf(faces, version);
	const names = rows.filter(([style]) => ['end', 'name'].includes(style)).length;
	const area = textAreaOf(shape, cell, rows.length);
	const text = rows.map(([style, line, change], row) =>
		line
			? `<text class="${style}${change ? ` ${style}--${change}` : ''}"${area.isCentred ? ' text-anchor="middle"' : ''} x="${round(area.x)}" y="${round(area.y + 12 + row * LINE)}">${escapeHtml(line)}</text>`
			: '',
	);

	return `<g class="box box--${saysKind(faces, version) ? kind : 'context'} n${index}"${attributes} transform="translate(${round(cell.x - cell.width / 2)} ${round(cell.y - cell.height / 2)})">${drawShape(shape, cell, names)}${drawPaper(rows, area, textWidthOf(faces))}${text.join('')}</g>`;
}
