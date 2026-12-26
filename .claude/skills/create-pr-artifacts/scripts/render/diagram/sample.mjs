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

/**
 * Returns the lines of a sample, each with whether the other version lacks it. Nothing is marked when the box is on one
 * side only, because the box itself says so.
 *
 * @param {{ sample?: string[] }} face The box.
 * @param {{ sample?: string[] } | null | undefined} other The same box in the other version.
 * @param {'added' | 'removed'} change What it means that the other version lacks a line.
 * @returns {{ text: string, change?: 'added' | 'removed' }[]} The lines.
 */
export function markSample({ sample = [] }, other, change) {
	const left = [...(other?.sample ?? [])];

	return sample.map((text) => {
		const index = left.indexOf(text);

		if (index >= 0) {
			left.splice(index, 1);
		}

		return other && index < 0 ? { text, change } : { text };
	});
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
