// Renders how the parts connect before and after the change, in the same viewer as the screenshots.
import { shortSha } from '../lib/core/short-sha.mjs';
import { compareStyle, renderComparison, renderModes } from './compare.mjs';
import { DIAGRAM_STYLE, KIND_NAMES, drawBeforeAndAfter, markReplacements, renderAsText } from './diagram.mjs';
import { escapeHtml, inlineCode, renderPage } from './page.mjs';

/** Space around and between two diagrams side by side, in pixels. */
const SPLIT_SPACE = 60;

const STYLE = `
main{max-width:1240px}
.controls{justify-content:space-between;margin-bottom:10px}
.shot{background:var(--inset);padding:12px}
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr));gap:14px;align-items:start}
.points{padding-left:20px;display:grid;gap:4px}
.key{display:inline-block;width:14px;height:14px;border:1.5px solid var(--muted);border-radius:4px;background:var(--card)}
.key--new{border-color:var(--green);background:var(--green-bg)}
.key--changed{border-color:var(--accent);background:var(--accent-bg)}
.key--removed{border-color:var(--red);background:var(--red-bg);border-style:dashed}
`;

/**
 * One side of the comparison.
 *
 * @typedef {object} ArchitectureSide
 * @property {import('./diagram.mjs').DiagramNode[]} nodes The parts.
 * @property {import('./diagram.mjs').DiagramEdge[]} edges How they connect.
 * @property {string[]} points What follows from this shape.
 */

/** Renders what follows from one side, and its diagram as text. */
function renderSide(name, side) {
	const list = side.points.map((point) => `<li>${inlineCode(point)}</li>`).join('');

	return `<section class="card"><h2>${name}</h2>${list ? `<ul class="points">${list}</ul>` : ''}${renderAsText(side)}</section>`;
}

/**
 * Renders the architecture comparison.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {{ title: string, summary: string, before: ArchitectureSide, after: ArchitectureSide }} data Both sides.
 * @returns {string} HTML.
 */
export function renderArchitecture(pr, { title, summary, ...data }) {
	const { before, after } = markReplacements(data.before, data.after);
	const isReplaced = before.nodes.some(({ mark }) => mark);
	const names = { ...KIND_NAMES, ...(isReplaced ? { removed: 'Removed or replaced by this PR' } : {}) };
	const kinds = new Set([...before.nodes, ...after.nodes].map(({ kind }) => kind));
	const legend = Object.entries(names)
		.filter(([kind]) => kinds.has(kind))
		.map(([kind, name]) => `<span class="chip"><span class="key key--${kind}"></span>${escapeHtml(name)}</span>`);
	const pictures = drawBeforeAndAfter(before, after);
	const comparison = renderComparison({
		label: title,
		sides: {
			before: { name: `Before · ${shortSha(pr.baseSha)}`, picture: pictures.before },
			after: { name: `After · ${shortSha(pr.headSha)}`, picture: pictures.after },
		},
		scrolls: true,
	});

	return renderPage(pr, {
		kind: 'Architecture',
		heading: title,
		summary,
		chips: legend,
		style: DIAGRAM_STYLE + compareStyle(pictures.leastWidth * 2 + SPLIT_SPACE) + STYLE,
		body: `<section class="card"><div class="row controls">${renderModes('split')}<p class="muted">Before is the code without this pull request. After is the code with it.</p></div>${comparison}</section><div class="sides">${renderSide('Before', before)}${renderSide('After', after)}</div>`,
	});
}
