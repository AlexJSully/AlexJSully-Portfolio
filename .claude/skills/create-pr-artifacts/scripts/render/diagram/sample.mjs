// Shows data as it is at one box, with a sign on each line that is gone, new or moved.
import { roomOf } from '../../lib/core/text/text-room.mjs';
import { escapeHtml } from '../text/html.mjs';

/** The most lines of data in one box, and the most characters in a line. */
export const SAMPLE = { lines: 8, characters: 36 };

/** The sign of a line that is gone or moved, in the version before, and of one that is new or moved, in the one after. */
const SIGNS = { removed: '−', added: '+' };

/** Style of samples outside a diagram. */
export const SAMPLE_STYLE = `
.sample{margin:0;padding:6px 8px;overflow-x:auto;border:1px solid var(--line);border-radius:6px;background:var(--inset);font-size:13px;line-height:1.5}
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
 * @typedef {{ text: string, change?: 'added' | 'removed', is?: string }} SampleLine
 *     `is` names what happens to a record, on the line that says so.
 */

/**
 * Returns the lines of both versions, each with whether the other version lacks it at that place in the order.
 *
 * @param {string[]} before The lines before.
 * @param {string[]} after The lines after.
 * @returns {[SampleLine[], SampleLine[]]} The lines before and after.
 */
export function markSamples(before, after) {
	const matches = matchLines(before, after);
	const mark = (lines, side, change) => {
		const kept = new Set(matches.map((pair) => pair[side]));

		return lines.map((text, index) => (kept.has(index) ? { text } : { text, change }));
	};

	return [mark(before, 0, 'removed'), mark(after, 1, 'added')];
}

/** Returns a text that is no longer than a line of a box, with a sign where it is cut. */
function cutText(text) {
	let room = 0;
	let kept = 0;

	for (const character of text) {
		room += roomOf(character, { isMonospace: true });

		if (room > SAMPLE.characters) {
			return `${text.slice(0, kept)}…`;
		}

		// The sign takes the room of one character.
		if (room < SAMPLE.characters) {
			kept += character.length;
		}
	}

	return text;
}

/**
 * Returns the first lines of a sample that fit in a box of a diagram.
 *
 * @param {SampleLine[]} [lines] The lines. A box without data has none.
 * @returns {SampleLine[]} Those that fit, with a sign in place of what is left out.
 */
export function shortenSample(lines = []) {
	const shown = lines.slice(0, SAMPLE.lines).map((line) => ({ ...line, text: cutText(line.text) }));

	return lines.length > SAMPLE.lines ? [...shown.slice(0, -1), { text: '…' }] : shown;
}

/**
 * Returns lines without a mark.
 *
 * @param {string[]} texts The lines.
 * @returns {SampleLine[]} Each as a line of a sample.
 */
export const plainLines = (texts) => texts.map((text) => ({ text }));

/** Returns a line with its sign, or with the same room where it has none. */
export const signLine = ({ text, change }) => `${change ? SIGNS[change] : ' '} ${text}`;

/**
 * Renders the lines of one version.
 *
 * @param {SampleLine[]} lines The lines.
 * @returns {string} HTML.
 */
export function renderLines(lines) {
	const rows = lines.map((line) => {
		const text = escapeHtml(signLine(line));

		return line.change ? `<span class="${line.change}">${text}</span>` : text;
	});

	return `<pre class="sample" translate="no">${rows.join('\n')}</pre>`;
}
