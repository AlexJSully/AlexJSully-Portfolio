// Renders how the parts connect and how data flows before and after the change, for a reader to explore.
import { shortSha } from '../../lib/core/text/short-sha.mjs';
import { renderChip } from '../colours/chip.mjs';
import { KIND_NAMES } from '../diagram/box.mjs';
import { DIAGRAM_STYLE, drawBeforeAndAfter, markArrows, markReplacements, renderAsText } from '../diagram/diagram.mjs';
import { FOCUS_STYLE, besideStyle, focusStyle, pickOnClick, renderFocus, renderMoves } from '../diagram/focus.mjs';
import { SAMPLE_STYLE } from '../diagram/sample.mjs';
import { renderShapes } from '../diagram/shapes.mjs';
import { ZOOMABLE, ZOOM_BUTTONS } from '../diagram/zoom.mjs';
import { readBoth } from '../page/methods.mjs';
import { renderPage } from '../page/page.mjs';
import { RECORDED } from '../page/sources.mjs';
import { compareStyle, renderComparison, renderModes, stackStyle } from '../parts/compare.mjs';
import { renderSection } from '../parts/section.mjs';
import { renderViewer } from '../parts/viewer.mjs';
import { escapeHtml, inlineCode, renderSynthetic } from '../text/html.mjs';
import { DATA_STYLE, nameArrows, renderDataChanges, renderDataStep, renderLinkedStep } from './data-flow.mjs';
import { EXPLORE_STYLE, explainParts, renderChanges } from './explore.mjs';
import { explainWalk } from './walk.mjs';

/** Space around and between two diagrams side by side, in pixels. */
const SPLIT_SPACE = 60;

/** Name of the comparison of the data. */
const DATA_VIEW = 'data';

/** What each colour of an arrow means. */
const ARROW_NAMES = { added: 'Arrow added', removed: 'Arrow removed' };

const STYLE = `
main{max-width:1480px}
.shot{background:var(--inset);padding:12px}
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr));gap:14px;align-items:start}
.shapes+.sides{margin-top:16px}
.points{padding-left:20px;display:grid;gap:4px}
.key{display:inline-block;width:14px;height:14px;border:1.5px solid var(--muted);border-radius:4px;background:var(--card)}
.key--new{border-color:var(--new);background:var(--new-bg)}
.key--changed{border-color:var(--changed);background:var(--changed-bg)}
.key--removed{border-color:var(--removed);background:var(--removed-bg);border-style:dashed}
.key--arrow{height:0;border-width:2px 0 0;border-radius:0}
.key--added{border-color:var(--new)}
.key--dropped{border-color:var(--removed);border-top-style:dashed}
`;

/**
 * One side of the comparison.
 *
 * @typedef {object} ArchitectureSide
 * @property {(import('../diagram/diagram.mjs').DiagramNode & { why?: string, files?: { path: string, lines?: [number, number] }[] })[]} nodes
 *     The parts, with why each changes and where its code is.
 * @property {import('../diagram/diagram.mjs').DiagramEdge[]} edges How they connect.
 * @property {string[]} points What follows from this shape.
 */

/**
 * How data flows on both sides.
 *
 * @typedef {object} DataFlow
 * @property {string} [skip] Why there is no diagram, in place of all else.
 * @property {string} summary What changes.
 * @property {import('../diagram/diagram.mjs').Graph} before Where data went, with the `record` of an arrow.
 * @property {import('../diagram/diagram.mjs').Graph} after Where data goes.
 * @property {{ start: string, end: string }} [ends] The boxes where something goes in and where the result comes out.
 * @property {import('../../lib/pull-request/record-changes.mjs').DataRecord[]} [records] The records whose fields the page compares.
 * @property {import('./walk.mjs').Step[]} walk The steps to follow.
 */

/** Renders what holds on each side, which is the shortest answer to what the change does. */
function renderPoints({ before, after }) {
	const side = (name, points) =>
		points.length > 0
			? `<div><h3>${name}</h3><ul class="points">${points.map((point) => `<li>${inlineCode(point)}</li>`).join('')}</ul></div>`
			: '';
	const sides = side('Before', before.points) + side('After', after.points);

	return sides && renderSection('What is different', `<div class="sides">${sides}</div>`);
}

/** Renders both sides of a comparison as text. */
function renderSidesAsText({ before, after }) {
	const part = (name, version) => `<div><h3>${name}</h3>${renderAsText([before, after], version)}</div>`;

	return `<div class="sides">${part('Before', 0)}${part('After', 1)}</div>`;
}

/**
 * Compares two graphs, and returns the comparison with its styles and what it holds. `explain` renders more about a
 * step, and `follower` names a comparison that moves along with this one.
 */
function compareGraphs(pr, { view, label, before, after, walk, explain, follower }) {
	const replaced = markReplacements(before, after);
	const marked = markArrows(replaced.before, replaced.after);
	const pictures = drawBeforeAndAfter(marked.before, marked.after, {
		id: `${view}-`,
		attributesOf: (index) => pickOnClick(view, walk.length + index),
	});
	const picks = [...explainWalk(walk, pictures, explain), ...explainParts(pr, pictures)];
	const comparison = renderComparison({
		label,
		sides: {
			before: { name: `Before · ${shortSha(pr.baseSha)}`, picture: pictures.before },
			after: { name: `After · ${shortSha(pr.headSha)}`, picture: pictures.after },
		},
		scrolls: true,
	});
	const shapes = renderShapes([...marked.before.nodes, ...marked.after.nodes]);
	const splitWidth = pictures.width * 2 + SPLIT_SPACE;

	return {
		...marked,
		merged: pictures,
		style: focusStyle(view, picks) + stackStyle(splitWidth, `:has([name=${view}])`) + besideStyle(view, splitWidth),
		html: `${renderViewer(renderModes(view, 'split') + ZOOM_BUTTONS + renderMoves(), renderFocus(view, picks, comparison, { follower, start: renderChanges(view, pictures, walk.length) }), ZOOMABLE)}${shapes}`,
	};
}

/** Explains the colours that the diagrams use. */
function renderLegend(graphs) {
	const nodes = graphs.flatMap((graph) => graph.nodes);
	const isReplaced = nodes.some(({ kind, mark }) => kind === 'removed' && mark);
	const names = { ...KIND_NAMES, ...(isReplaced ? { removed: 'Removed or replaced by this PR' } : {}) };
	const kinds = new Set(nodes.map(({ kind }) => kind));
	const changes = new Set(graphs.flatMap(({ edges }) => edges.map(({ change }) => change)));
	const chip = (key, name) => renderChip('fact', `<span class="key key--${key}"></span>${escapeHtml(name)}`);

	return [
		...Object.entries(names)
			.filter(([kind]) => kinds.has(kind))
			.map(([kind, name]) => chip(kind, name)),
		...Object.entries(ARROW_NAMES)
			.filter(([change]) => changes.has(change))
			.map(([change, name]) => chip(`arrow key--${change === 'added' ? 'added' : 'dropped'}`, name)),
	];
}

/** Returns the graph with a mark on the boxes where the data starts and ends, if the flow has them. */
function markEnds(graph, ends = {}) {
	const nodes = graph.nodes.map((node) => {
		const end = ['start', 'end'].find((name) => ends[name] === node.id);

		return end ? { ...node, end } : node;
	});

	return { ...graph, nodes };
}

/** Compares where data goes and what it is at each place, with the fields of the record that each step carries. */
function compareData(pr, { before, after, records = [], walk, ends }) {
	return compareGraphs(pr, {
		view: DATA_VIEW,
		label: 'How data flows',
		before: markEnds(nameArrows(before, records), ends),
		after: markEnds(nameArrows(after, records), ends),
		walk,
		explain: (step, edges, nodes) => renderDataStep(step, edges, { nodes, records }),
	});
}

/** Compares the parts. A step moves the data along with it only where it names a step of the data. */
function compareParts(pr, { title, before, after, walk }, data, flow) {
	const explain = ({ dataStep }) =>
		dataStep
			? renderLinkedStep(data.walk[dataStep - 1], dataStep - 1, { view: DATA_VIEW, nodes: flow.merged.nodes })
			: '';

	return compareGraphs(pr, {
		view: 'parts',
		label: title,
		before,
		after,
		walk,
		...(flow ? { explain, follower: DATA_VIEW } : {}),
	});
}

/** Renders all that the page says about the data. */
function renderFlow({ summary, before, after, records = [] }, flow, { comes, story, follows, lanes, added }) {
	const labels = new Map([...before.nodes, ...after.nodes].map(({ id, label }) => [id, label]));
	const told = renderSection(
		'How the data flows',
		`<p>${inlineCode(summary)}</p><p>${escapeHtml(comes)}</p>${renderSynthetic('These records were written for this page. What happens to each one, and every reason, is from a run of the code of both commits.')}${story(labels)}`,
		{ id: RECORDED },
	);
	const drawn = renderSection(
		'Where the data goes',
		`<p>${inlineCode(follows)}</p>${flow.html}${renderSidesAsText(flow)}`,
	);

	return told + drawn + lanes + renderDataChanges(flow.merged, records) + added;
}

/** Says how the page was made: from the code of both commits, and where records were followed, from runs of it. */
function describeMaking(pr, recorded) {
	const drawn =
		'Nothing was run for the boxes and arrows. The model read the code of both commits, and scripts drew what it wrote down.';

	if (!recorded) {
		return readBoth(pr, drawn);
	}

	return {
		...recorded,
		ran: [drawn, ...recorded.ran],
		synthetic: ['The records that both commits were given, and what is read beside them.', ...recorded.synthetic],
	};
}

/**
 * Renders the architecture comparison.
 *
 * @param {import('../page/page.mjs').PullRequest} pr The pull request.
 * @param {{ title: string, summary: string, before: ArchitectureSide, after: ArchitectureSide, walk: import('./walk.mjs').Step[], data?: DataFlow }} content
 *     Both sides, the walk through them, and how data flows, or why that is not shown.
 * @param {ReturnType<typeof import('./pipeline.mjs').renderPipeline>} [recorded] What the run of both commits
 *     recorded, without which the page shows no data.
 * @returns {string} HTML.
 */
export function renderArchitecture(pr, { title, summary, before, after, walk, data }, recorded) {
	const flow = recorded ? compareData(pr, recorded.fill(data)) : null;
	const parts = compareParts(pr, { title, before, after, walk }, data, flow);
	const shown = [parts, ...(flow ? [flow] : [])];

	return renderPage(pr, {
		kind: 'Architecture',
		heading: title,
		summary,
		chips: renderLegend(shown.flatMap((item) => [item.before, item.after])),
		style: [
			DIAGRAM_STYLE,
			compareStyle(),
			FOCUS_STYLE,
			EXPLORE_STYLE,
			DATA_STYLE,
			SAMPLE_STYLE,
			STYLE,
			...shown.map(({ style }) => style),
			recorded?.style ?? '',
		].join(''),
		body: `${renderPoints({ before, after })}${renderSection('How the parts connect', `<p class="muted">Before is the code without this pull request. After is the code with it.</p>${parts.html}${renderSidesAsText(parts)}`)}${flow ? renderFlow(data, flow, recorded) : ''}`,
		notes: recorded?.notes,
		making: describeMaking(pr, recorded?.making),
	});
}
