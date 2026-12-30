// Shows data as it is at one box, with a sign on each line that is gone, new or moved.
import { roomOf } from '../../lib/core/text/text-room.mjs';
import { escapeHtml, inlineCode } from '../text/html.mjs';
import { renderBothSides } from './focus.mjs';

/** The most lines of data in one box, and the most characters in a line. */
export const SAMPLE = { lines: 8, characters: 36 };

/** The sign of a line that is gone or moved, in the version before, and of one that is new or moved, in the one after. */
const SIGNS = { removed: '−', added: '+' };

/** Style of samples outside a diagram. */
export const SAMPLE_STYLE = `
.sample{margin:0;padding:6px 8px;overflow-x:auto;border:1px solid var(--line);border-radius:6px;background:var(--inset);font-size:13px;line-height:1.5}
.samples{display:grid;gap:8px}
.samples h4{color:var(--fg)}
`;

/** The most pairs of lines that are compared with each other, which keeps the time and the memory of that small. */
const MOST_PAIRS = 4_000_000;

/** Returns the position in each version of the lines that both have in the same order, as many as there are. */
function matchInOrder(before, after) {
	// The cell at two positions is the most lines that the rest of both versions share.
	const shared = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1));

	for (let older = before.length - 1; older >= 0; older -= 1) {
		for (let newer = after.length - 1; newer >= 0; newer -= 1) {
			shared[older][newer] =
				before[older] === after[newer]
					? shared[older + 1][newer + 1] + 1
					: Math.max(shared[older + 1][newer], shared[older][newer + 1]);
		}
	}

	const matches = [];
	let [older, newer] = [0, 0];

	while (older < before.length && newer < after.length) {
		if (before[older] === after[newer]) {
			matches.push([older, newer]);
			older += 1;
			newer += 1;
		} else if (shared[older + 1][newer] >= shared[older][newer + 1]) {
			older += 1;
		} else {
			newer += 1;
		}
	}

	return matches;
}

/**
 * Matches the lines of both versions. Those of a long text are matched from its start and its end, and between them only
 * where few enough are left.
 */
function matchLines(before, after) {
	const isLong = (one, other) => one.length * other.length > MOST_PAIRS;

	if (!isLong(before, after)) {
		return matchInOrder(before, after);
	}

	const shortest = Math.min(before.length, after.length);
	let [first, last] = [0, 0];

	while (first < shortest && before[first] === after[first]) {
		first += 1;
	}

	while (last < shortest - first && before.at(-1 - last) === after.at(-1 - last)) {
		last += 1;
	}

	const [older, newer] = [before, after].map((lines) => lines.slice(first, lines.length - last));
	const between = isLong(older, newer) ? [] : matchInOrder(older, newer);

	return [
		...Array.from({ length: first }, (_, index) => [index, index]),
		...between.map(([was, now]) => [first + was, first + now]),
		...Array.from({ length: last }, (_, index) => [before.length - 1 - index, after.length - 1 - index]),
	];
}

/**
 * A line of a sample.
 *
 * @typedef {{ text: string, change?: 'added' | 'removed' }} SampleLine
 */

/**
 * Returns the lines of both versions of a sample, each with whether the other version lacks it at that place in the
 * order. Nothing is marked when the box is on one side only, because the box itself says so, and no words are that stand
 * where a box holds no data.
 *
 * @param {({ sample?: string[], isEmpty?: boolean } | null)[]} faces The box before and after. A diagram without a
 *     comparison has one.
 * @returns {[SampleLine[], SampleLine[]]} The lines before and after.
 */
export function markSamples([before, after]) {
	const [older, newer] = [before?.sample ?? [], after?.sample ?? []];
	const matches = matchLines(older, newer);
	const mark = (lines, side, change) => {
		const kept = new Set(matches.map((pair) => pair[side]));
		const isPlain = !before || !after || [before, after][side].isEmpty;

		return lines.map((text, index) => (isPlain || kept.has(index) ? { text } : { text, change }));
	};

	return [mark(older, 0, 'removed'), mark(newer, 1, 'added')];
}

/** Returns a text that is no longer than a line of a box, with a sign where it is cut. */
function cutText(text) {
	const fits = (part) => roomOf(part, { isMonospace: true }) <= SAMPLE.characters;

	if (fits(text)) {
		return text;
	}

	const characters = [...text];

	while (!fits(`${characters.join('')}…`)) {
		characters.pop();
	}

	return `${characters.join('')}…`;
}

/**
 * Returns the lines of both versions of a sample that fit in a box of a diagram: those around the first one that differs.
 *
 * @param {({ sample?: string[] } | null)[]} faces The box before and after.
 * @returns {[SampleLine[], SampleLine[]]} The lines before and after, with a sign in place of what is left out.
 */
export function shortenSamples(faces) {
	const versions = markSamples(faces);
	const differing = versions.map((lines) => lines.findIndex(({ change }) => change)).filter((index) => index >= 0);
	const first = Math.min(...differing, Infinity);

	return versions.map((lines) => {
		const last = Math.max(0, lines.length - SAMPLE.lines);
		const start = Number.isFinite(first) ? Math.min(Math.max(0, first - 1), last) : 0;
		const shown = lines.slice(start, start + SAMPLE.lines).map((line) => ({ ...line, text: cutText(line.text) }));

		if (start > 0) {
			shown[0] = { text: '…' };
		}

		if (start < last) {
			shown[shown.length - 1] = { text: '…' };
		}

		return shown;
	});
}

/** Returns a line with its sign, or with the same room where it has none. */
export const signLine = ({ text, change }) => `${change ? SIGNS[change] : ' '} ${text}`;

/**
 * Renders the lines of one version.
 *
 * @param {SampleLine[]} lines The lines.
 * @param {(text: string, index: number) => string} [write] Writes the text of a line as HTML.
 * @returns {string} HTML.
 */
export function renderLines(lines, write = escapeHtml) {
	const rows = lines.map((line, index) => {
		const text = signLine({ ...line, text: '' }) + write(line.text, index);

		return line.change ? `<span class="${line.change}">${text}</span>` : text;
	});

	return `<pre class="sample" translate="no">${rows.join('\n')}</pre>`;
}

/**
 * Renders the sample of a box before and after, once when it is the same.
 *
 * @param {string} title What the sample is.
 * @param {{ faces: ({ sample?: string[] } | null)[] }} node The box.
 * @returns {string} HTML, which is empty for a box without a sample.
 */
export function renderSample(title, { faces }) {
	if (!faces.some((face) => face?.sample)) {
		return '';
	}

	const [older, newer] = markSamples(faces).map((lines) =>
		lines.length > 0 ? renderLines(lines) : '<p class="muted">Nothing.</p>',
	);

	return `<div class="samples"><h4>${inlineCode(title)}</h4>${renderBothSides(older, newer)}</div>`;
}
