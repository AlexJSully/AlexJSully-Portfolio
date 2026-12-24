// Renders how the parts connect and how data flows before and after the change, for a reader to explore.
import { shortSha } from '../lib/core/short-sha.mjs';
import { compareStyle, renderComparison, renderModes } from './compare.mjs';
import { DATA_STYLE, nameArrows, renderCarried, renderDataChanges } from './data-flow.mjs';
import {
	DIAGRAM_STYLE,
	KIND_NAMES,
	drawBeforeAndAfter,
	markArrows,
	markReplacements,
	renderAsText,
} from './diagram.mjs';
import { EXPLORE_STYLE, explainParts } from './explore.mjs';
import { FOCUS_STYLE, focusStyle, pickOnClick, renderFocus } from './focus.mjs';
import { escapeHtml, inlineCode, renderPage } from './page.mjs';
import { explainWalk } from './walk.mjs';

/** Space around and between two diagrams side by side, in pixels. */
const SPLIT_SPACE = 60;

/** What each colour of an arrow means. */
const ARROW_NAMES = { added: 'Arrow added', removed: 'Arrow removed' };

const STYLE = `
main{max-width:1480px}
.controls{justify-content:space-between;margin-bottom:10px}
.shot{background:var(--inset);padding:12px}
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr));gap:14px;align-items:start}
.points{padding-left:20px;display:grid;gap:4px}
.key{display:inline-block;width:14px;height:14px;border:1.5px solid var(--muted);border-radius:4px;background:var(--card)}
.key--new{border-color:var(--green);background:var(--green-bg)}
.key--changed{border-color:var(--accent);background:var(--accent-bg)}
.key--removed{border-color:var(--red);background:var(--red-bg);border-style:dashed}
.key--arrow{height:0;border-width:2px 0 0;border-radius:0}
.key--added{border-color:var(--green)}
.key--dropped{border-color:var(--red);border-top-style:dashed}
.terms{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 14px;margin:0}
.terms dt{font-weight:600}.terms dd{margin:0}
@media (max-width:600px){.terms{grid-template-columns:1fr}.terms dd{margin-bottom:6px}}
`;

/**
 * One side of the comparison.
 *
 * @typedef {object} ArchitectureSide
 * @property {(import('./diagram.mjs').DiagramNode & { why?: string, files?: { path: string, lines?: [number, number] }[] })[]} nodes
 *     The parts, with why each changes and where its code is.
 * @property {import('./diagram.mjs').DiagramEdge[]} edges How they connect.
 * @property {string[]} points What follows from this shape.
 */

/**
 * How data flows on both sides.
 *
 * @typedef {object} DataFlow
 * @property {string} summary What changes.
 * @property {import('./diagram.mjs').Graph} before Where each record went, with the `record` of each arrow.
 * @property {import('./diagram.mjs').Graph} after Where each record goes.
 * @property {import('../lib/pull-request/record-changes.mjs').DataRecord[]} records What travels.
 * @property {import('./walk.mjs').Step[]} walk The steps to follow.
 */

/** Renders what follows from one side, and its diagram as text. */
function renderSide(name, side) {
	const list = side.points.map((point) => `<li>${inlineCode(point)}</li>`).join('');

	return `<section class="card"><h2>${name}</h2>${list ? `<ul class="points">${list}</ul>` : ''}${renderAsText(side)}</section>`;
}

/** Compares two graphs, and returns the comparison with its picks, its styles, and what it holds. */
function compareGraphs(pr, view, label, sides, walk, renderMore) {
	const replaced = markReplacements(sides.before, sides.after);
	const { before, after } = markArrows(replaced.before, replaced.after);
	const pictures = drawBeforeAndAfter(before, after, {
		id: `${view}-`,
		attributesOf: (index) => pickOnClick(view, walk.length + index),
	});
	const picks = [...explainWalk(walk, pictures, renderMore), ...explainParts(pr, pictures)];
	const comparison = renderComparison({
		label,
		sides: {
			before: { name: `Before · ${shortSha(pr.baseSha)}`, picture: pictures.before },
			after: { name: `After · ${shortSha(pr.headSha)}`, picture: pictures.after },
		},
		scrolls: true,
	});

	return {
		before,
		after,
		merged: pictures,
		style: focusStyle(view, picks),
		html: renderFocus(view, picks, comparison),
	};
}

/** Explains the colours that the diagrams use. */
function renderLegend(graphs) {
	const nodes = graphs.flatMap((graph) => graph.nodes);
	const isReplaced = nodes.some(({ kind, mark }) => kind === 'removed' && mark);
	const names = { ...KIND_NAMES, ...(isReplaced ? { removed: 'Removed or replaced by this PR' } : {}) };
	const kinds = new Set(nodes.map(({ kind }) => kind));
	const changes = new Set(graphs.flatMap(({ edges }) => edges.map(({ change }) => change)));
	const chip = (key, name) => `<span class="chip"><span class="key key--${key}"></span>${escapeHtml(name)}</span>`;

	return [
		...Object.entries(names)
			.filter(([kind]) => kinds.has(kind))
			.map(([kind, name]) => chip(kind, name)),
		...Object.entries(ARROW_NAMES)
			.filter(([change]) => changes.has(change))
			.map(([change, name]) => chip(`arrow key--${change === 'added' ? 'added' : 'dropped'}`, name)),
	];
}

/** Explains the words that a reader may not know. */
function renderTerms(terms) {
	const items = terms.map(({ term, meaning }) => `<dt>${inlineCode(term)}</dt><dd>${inlineCode(meaning)}</dd>`);

	return items.length > 0
		? `<section class="card"><h2>Terms</h2><dl class="terms">${items.join('')}</dl></section>`
		: '';
}

/** Compares where data goes, with the fields of the record that each step carries. */
function compareData(pr, { before, after, records, walk }) {
	const sides = { before: nameArrows(before, records), after: nameArrows(after, records) };

	return compareGraphs(pr, 'data', 'How data flows', sides, walk, (edges) => renderCarried(edges, records));
}

/**
 * Renders the architecture comparison.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {{ title: string, summary: string, before: ArchitectureSide, after: ArchitectureSide, walk: import('./walk.mjs').Step[], terms?: { term: string, meaning: string }[], data?: DataFlow }} content
 *     Both sides, the walk through them, the terms they use, and how data flows when that changes.
 * @returns {string} HTML.
 */
export function renderArchitecture(pr, { title, summary, before, after, walk, terms = [], data }) {
	const parts = compareGraphs(pr, 'parts', title, { before, after }, walk);
	const flow = data ? compareData(pr, data) : null;
	const shown = [parts, ...(flow ? [flow] : [])];
	const leastWidth = Math.max(...shown.map(({ merged }) => merged.leastWidth));
	const flowCards = flow
		? `<section class="card"><h2>How the data flows</h2><p class="lede">${inlineCode(data.summary)}</p>${flow.html}</section>${renderDataChanges(flow.merged, data.records)}`
		: '';

	return renderPage(pr, {
		kind: 'Architecture',
		heading: title,
		summary,
		chips: renderLegend(shown.flatMap((item) => [item.before, item.after])),
		style: [
			DIAGRAM_STYLE,
			compareStyle(leastWidth * 2 + SPLIT_SPACE),
			FOCUS_STYLE,
			EXPLORE_STYLE,
			DATA_STYLE,
			STYLE,
			...shown.map(({ style }) => style),
		].join(''),
		body: `${renderTerms(terms)}<section class="card"><h2>How the parts connect</h2><div class="row controls">${renderModes('split')}<p class="muted">Before is the code without this pull request. After is the code with it.</p></div>${parts.html}</section>${flowCards}<div class="sides">${renderSide('Before', parts.before)}${renderSide('After', parts.after)}</div>`,
	});
}
