// Shows made-up data as it is at one box, with the lines that only one side of the comparison has.
import { escapeHtml } from '../page.mjs';

/** The sign of a line that only the version before, or only the one after, has. */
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
 * Returns the lines of a sample, each with whether the other version lacks it at that place in the order. Nothing is
 * marked when the box is on one side only, because the box itself says so.
 *
 * @param {{ sample?: string[] }} face The box.
 * @param {{ sample?: string[] } | null | undefined} other The same box in the other version.
 * @param {'added' | 'removed'} change What it means that the other version lacks a line.
 * @returns {{ text: string, change?: 'added' | 'removed' }[]} The lines.
 */
export function markSample({ sample = [] }, other, change) {
	const others = other?.sample ?? [];
	// Both sides match before with after, so that they agree on which of two swapped lines moved.
	const kept =
		change === 'removed'
			? matchLines(sample, others).map(([older]) => older)
			: matchLines(others, sample).map(([, newer]) => newer);

	return sample.map((text, index) => (other && !kept.includes(index) ? { text, change } : { text }));
}

/** Returns a line with its sign, or with the same room where it has none. */
export const signLine = ({ text, change }) => `${change ? SIGNS[change] : ' '} ${text}`;

/** Renders the lines of one version. */
function renderLines(lines) {
	const rows = lines.map((line) => {
		const text = escapeHtml(signLine(line));

		return line.change ? `<span class="${line.change}">${text}</span>` : text;
	});

	return `<pre class="sample">${rows.join('\n')}</pre>`;
}

/**
 * Renders the sample of a box before and after, once when it is the same.
 *
 * @param {string} title What the sample is.
 * @param {{ faces: ({ sample?: string[] } | null)[] }} node The box.
 * @returns {string} HTML, which is empty for a box without a sample.
 */
export function renderSample(title, { faces: [before, after] }) {
	if (!before?.sample && !after?.sample) {
		return '';
	}

	const older = markSample(before ?? {}, after, 'removed');
	const newer = markSample(after ?? {}, before, 'added');
	const isSame = JSON.stringify(before?.sample) === JSON.stringify(after?.sample);
	const part = (name, lines) =>
		`<div><h4>${name}</h4>${lines.length > 0 ? renderLines(lines) : '<p class="muted">Nothing.</p>'}</div>`;

	return `<div class="samples"><h4>${escapeHtml(title)}</h4><div class="versions">${isSame ? part('Same before and after', newer) : part('Before', older) + part('After', newer)}</div></div>`;
}
