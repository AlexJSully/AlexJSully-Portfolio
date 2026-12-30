// Draws a box of a diagram: its shape, its text, and the data in it.
import { escapeHtml } from '../text/html.mjs';
import { markSamples, signLine } from './sample.mjs';
import { LINE, drawShape, round, sizeOfShape, textAreaOf } from './shapes.mjs';

/** Width of the text in a box, and the most that the lines of a sample give it, in pixels. */
const TEXT_WIDTH = 156;
const SAMPLE_WIDTH = 280;

/** About how wide a character of each style is, in pixels. */
const CHAR_WIDTH = { end: 8.2, name: 7.4, what: 6.8, mark: 7.5, data: 7.9 };

/** What each kind is called in the legend. `context` boxes carry no mark. */
export const KIND_NAMES = {
	new: 'Added by this PR',
	changed: 'Changed by this PR',
	removed: 'Removed by this PR',
	context: 'Not changed',
};

/** What stands above the name of the box where data enters a flow, and of the one where its result comes out. */
const END_NAMES = { start: '▶ Start', end: '■ End' };

/** Returns the words that say how the pull request affects a box. */
export const markOf = ({ kind, mark }) => mark ?? KIND_NAMES[kind];

/** Style of the boxes. */
export const BOX_STYLE = `
.box text{fill:var(--fg)}
.box .name{font-weight:650}
.box .end{fill:var(--accent);font-size:13px;font-weight:700}
.box .what{fill:var(--muted);font-size:13px}
.box .mark{font-size:13px;font-weight:700}
.box .data{font:13px ui-monospace,SFMono-Regular,Consolas,monospace}
.box .data--added{fill:var(--new);font-weight:700}
.box .data--removed{fill:var(--removed);font-weight:700}
.box .paper{fill:var(--inset);stroke:none}
.box--new :is(.outline,.stroke){stroke:var(--new)}
.box--new .outline{fill:var(--new-bg);stroke-width:1.5}
.box--new .mark{fill:var(--new)}
.box--changed :is(.outline,.stroke){stroke:var(--changed)}
.box--changed .outline{fill:var(--changed-bg);stroke-width:1.5}
.box--changed .mark{fill:var(--changed)}
.box--removed :is(.outline,.stroke){stroke:var(--removed)}
.box--removed .outline{fill:var(--removed-bg);stroke-width:1.5;stroke-dasharray:5 3}
.box--removed .mark{fill:var(--removed)}
.box--new .what,.box--changed .what,.box--removed .what{fill:var(--fg)}
`;

/** Splits a word longer than `width`, after a separator or before a capital where it has one. */
function splitWord(word, width) {
	if (word.length <= width) {
		return [word];
	}

	const breaks = [...word.matchAll(/[/_.:-](?=.)|[a-z0-9](?=[A-Z])/g)].map(({ index }) => index + 1);
	const at = breaks.findLast((index) => index <= width) ?? width;

	return [word.slice(0, at), ...splitWord(word.slice(at), width)];
}

/**
 * Breaks text into lines, splitting a word that is longer than one.
 *
 * @param {string} text The text.
 * @param {number} width The most characters in a line.
 * @returns {string[]} The lines.
 */
export function wrap(text, width) {
	const lines = [''];

	for (const word of text.split(/\s+/).flatMap((part) => splitWord(part, width))) {
		const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;

		if (joined.length <= width) {
			lines[lines.length - 1] = joined;
		} else {
			lines.push(word);
		}
	}

	return lines;
}

/** Returns the width of the text of a box, in which its longest line of a sample fits. Every version has the same one. */
function textWidthOf(faces) {
	const lines = faces.flatMap((face) => face?.sample ?? []);
	const widest = Math.max(0, ...lines.map((text) => Math.ceil(signLine({ text }).length * CHAR_WIDTH.data)));

	return Math.max(TEXT_WIDTH, Math.min(SAMPLE_WIDTH, widest));
}

/**
 * Returns the lines of text in one version of a box, each with its style, and with its change in a sample. A sample
 * takes as many lines as the longer version of it, so that the mark below it stays in place.
 */
function rowsOf(faces, version) {
	const face = faces[version];
	const width = textWidthOf(faces);
	const linesOf = (style, text) => wrap(text, Math.floor(width / CHAR_WIDTH[style])).map((line) => [style, line]);
	const sample = markSamples(faces)[version];
	const length = Math.max(...faces.map((item) => item?.sample?.length ?? 0));
	// A decision holds no sample, and has no room for one.
	const padding = face.shape === 'decision' ? 0 : length - sample.length;

	return [
		...(face.end ? [['end', END_NAMES[face.end]]] : []),
		...linesOf('name', face.label),
		...(face.detail ? linesOf('what', face.detail) : []),
		// A space at the start of a line is dropped from SVG text, and a no-break space is not.
		...sample.map((line) => ['data', signLine(line).replaceAll(' ', '\u00a0'), line.change]),
		...Array(padding).fill(['data', '']),
		...(face.kind === 'context' ? [] : linesOf('mark', markOf(face))),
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

		const widths = rowsOf(faces, version).map(([style, line]) => line.length * CHAR_WIDTH[style]);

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

	return `<g class="box box--${kind} n${index}"${attributes} transform="translate(${round(cell.x - cell.width / 2)} ${round(cell.y - cell.height / 2)})">${drawShape(shape, cell, names)}${drawPaper(rows, area, textWidthOf(faces))}${text.join('')}</g>`;
}
