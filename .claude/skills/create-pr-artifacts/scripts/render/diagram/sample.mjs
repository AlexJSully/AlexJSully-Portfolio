// Shows made-up data as it is at one box, with a sign on each line that is gone, new or moved.
import { renderBothSides } from '../focus.mjs';
import { escapeHtml } from '../page.mjs';

/** The sign of a line that is gone or moved, in the version before, and of one that is new or moved, in the one after. */
const SIGNS = { removed: '−', added: '+' };

/** Style of samples outside a diagram. */
export const SAMPLE_STYLE = `
.sample{margin:0;padding:6px 8px;overflow-x:auto;border:1px solid var(--line);border-radius:6px;background:var(--inset);font-size:12px;line-height:1.5}
.samples{display:grid;gap:8px}
.samples h4{color:var(--fg)}
`;

/** Returns the position in each version of the lines that both have in the same order, as many as there are. */
function matchLines(before, after) {
	// The cell at two positions is the most lines that the rest of both versions share.
	const shared = Array.from({ length: before.length + 1 }, () => Array(after.length + 1).fill(0));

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
 * A line of a sample.
 *
 * @typedef {{ text: string, change?: 'added' | 'removed' }} SampleLine
 */

/**
 * Returns the lines of both versions of a sample, each with whether the other version lacks it at that place in the
 * order. Nothing is marked when the box is on one side only, because the box itself says so.
 *
 * @param {({ sample?: string[] } | null)[]} faces The box before and after. A diagram without a comparison has one.
 * @returns {[SampleLine[], SampleLine[]]} The lines before and after.
 */
export function markSamples([before, after]) {
	const [older, newer] = [before?.sample ?? [], after?.sample ?? []];
	const kept = matchLines(older, newer);
	const mark = (lines, side, change) =>
		lines.map((text, index) =>
			!before || !after || kept.some((pair) => pair[side] === index) ? { text } : { text, change },
		);

	return [mark(older, 0, 'removed'), mark(newer, 1, 'added')];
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

	return `<div class="samples"><h4>${escapeHtml(title)}</h4>${renderBothSides(older, newer)}</div>`;
}
