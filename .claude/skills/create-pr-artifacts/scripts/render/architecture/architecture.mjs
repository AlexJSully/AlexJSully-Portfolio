// Renders how the parts connect and how data flows before and after the change, for a reader to explore.
import { shortSha } from '../../lib/core/text/short-sha.mjs';
import { renderChip } from '../colours/chip.mjs';
import { KIND_NAMES } from '../diagram/box.mjs';
import { DIAGRAM_STYLE, drawBeforeAndAfter, listGraph, markArrows, markReplacements } from '../diagram/diagram.mjs';
import { FOCUS_STYLE, besideStyle, focusStyle, pickOnClick, renderFocus, renderMoves } from '../diagram/focus.mjs';
import { SAMPLE_STYLE } from '../diagram/sample.mjs';
import { renderShapes } from '../diagram/shapes.mjs';
import { ZOOMABLE, ZOOM_BUTTONS } from '../diagram/zoom.mjs';
import { readBoth } from '../page/methods.mjs';
import { renderPage } from '../page/page.mjs';
import { RECORDED } from '../page/sources.mjs';
import { compareStyle, renderChoices, renderComparison, renderModes, stackStyle } from '../parts/compare.mjs';
import { renderFold, renderSection } from '../parts/section.mjs';
import { BAR_HEIGHT, renderViewer } from '../parts/viewer.mjs';
import { escapeHtml, inlineCode, renderSynthetic } from '../text/html.mjs';
import {
	DATA_STYLE,
	nameArrows,
	renderCarried,
	renderDataChanges,
	renderDestinations,
	renderLinkedStep,
} from './data-flow.mjs';
import { EXPLORE_STYLE, explainParts, renderChanges } from './explore.mjs';
import { explainWalk } from './walk.mjs';

/** Space around and between two diagrams side by side, in pixels. */
const SPLIT_SPACE = 60;

/** Name of the comparison of the data. */
const DATA_VIEW = 'data';

/** The two ways to read a comparison. */
const SHOWN = { diagram: 'Diagram', text: 'Text' };

/** Selects a viewer whose text is shown in place of its diagram. */
const AS_TEXT = '.viewer:has([name^=show-][value=text]:checked)';

/** What each colour of an arrow means. */
const ARROW_NAMES = { added: 'Arrow added', removed: 'Arrow removed' };

const STYLE = `
main{max-width:1480px}
.shot{background:var(--inset);padding:12px}
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr));gap:14px;align-items:start}
.colours{margin-bottom:10px}
.as-written>h3{margin-top:18px}
.viewer .shapes{margin-top:14px}
@media not print{.as-written{display:none}${AS_TEXT} .as-written{display:block}${AS_TEXT} :is(.colours,.focus,.shapes,.zooms,.moves,.choices:has([name^=mode-])){display:none}}
@media print{.as-written{margin-top:16px}}
@media (max-width:600px){${AS_TEXT} .tools{display:flex;top:0;height:${BAR_HEIGHT}px}.tools:has([name^=show-]):has(.moves) .zooms{grid-area:1/2/auto/-1;justify-self:end}}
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

/** Lists the boxes and arrows of both sides of a comparison. */
function renderSidesAsText({ before, after }) {
	const part = (name, version) => `<div class="as-text"><h3>${name}</h3>${listGraph([before, after], version)}</div>`;

	return `<div class="sides">${part('Before', 0)}${part('After', 1)}</div>`;
}

/** Marks what one side alone has, and what replaced what. */
function markSides({ before, after }) {
	const replaced = markReplacements(before, after);

	return markArrows(replaced.before, replaced.after);
}

/**
 * One way through a comparison of two graphs.
 *
 * @typedef {object} Way
 * @property {import('../diagram/diagram.mjs').Graph} before The graph before.
 * @property {import('../diagram/diagram.mjs').Graph} after The graph after.
 * @property {import('./walk.mjs').Step[]} walk The steps.
 * @property {Parameters<typeof explainWalk>[2]} [explain] Renders what there is to know about a step.
 * @property {(box: string) => string} [holds] Renders the data at a box.
 * @property {string} [start] What to show while nothing is picked, in place of what changes, as HTML.
 * @property {string} [label] Text of the button that shows it, as HTML, where there is more than one.
 */

/** Draws one way through a comparison, whose picks start at a position among those of all. */
function drawWay(pr, { view, label, scene, first }, way) {
	const marked = markSides(way);
	const { walk } = way;
	const pictures = drawBeforeAndAfter(marked.before, marked.after, {
		id: scene === 0 ? `${view}-` : `${view}-${scene}-`,
		attributesOf: (index) => pickOnClick(view, first + walk.length + index, scene),
		asText: 'Text, above the diagram, shows the same content.',
	});

	return {
		pictures,
		graphs: [marked.before, marked.after],
		scene: {
			label: way.label,
			start: way.start ?? renderChanges(view, pictures, first + walk.length),
			picks: [...explainWalk(walk, pictures, way.explain), ...explainParts(pr, pictures, way.holds)],
			comparison: renderComparison({
				label,
				sides: {
					before: { name: `Before · ${shortSha(pr.baseSha)}`, picture: pictures.before },
					after: { name: `After · ${shortSha(pr.headSha)}`, picture: pictures.after },
				},
				scrolls: true,
			}),
		},
	};
}

/**
 * Compares two graphs along one or more ways, and returns the comparison with its styles and what it holds. `follower` names
 * a comparison that moves along with this one, and `asText` says the same as the diagrams, as HTML.
 */
function compareGraphs(pr, { view, label, ways, follower, asText }) {
	const drawn = [];
	let first = 0;

	for (const [scene, way] of ways.entries()) {
		drawn.push(drawWay(pr, { view, label, scene, first }, way));
		first += drawn.at(-1).scene.picks.length;
	}

	const graphs = drawn.flatMap((way) => way.graphs);
	const scenes = drawn.map(({ scene }) => scene);
	const width = Math.max(...drawn.map(({ pictures }) => pictures.width));
	const splitWidth = width * 2 + SPLIT_SPACE;
	const tools = [
		renderChoices(`show-${view}`, 'How to show it', SHOWN),
		renderModes(view, 'split'),
		ZOOM_BUTTONS,
		renderMoves(),
	];

	return {
		style:
			focusStyle(
				view,
				scenes.map(({ picks }) => picks),
			) +
			stackStyle(splitWidth, `:has([name=${view}])`) +
			besideStyle(view, splitWidth, width + SPLIT_SPACE),
		html: renderViewer(
			tools.join(''),
			`${renderLegend(graphs)}${renderFocus(view, scenes, { follower })}${renderShapes(graphs.flatMap(({ nodes }) => nodes))}<div class="as-written">${asText(drawn[0].pictures)}</div>`,
			ZOOMABLE,
		),
	};
}

/** Explains the colours that the diagrams use, and the signs of the lines in their boxes. */
function renderLegend(graphs) {
	const nodes = graphs.flatMap((graph) => graph.nodes);
	const isReplaced = nodes.some(({ kind, mark }) => kind === 'removed' && mark);
	const names = { ...KIND_NAMES, ...(isReplaced ? { removed: 'Removed or replaced by this PR' } : {}) };
	const kinds = new Set(nodes.map(({ kind }) => kind));
	const changes = new Set(graphs.flatMap(({ edges }) => edges.map(({ change }) => change)));
	const chip = (key, name) => renderChip('fact', `<span class="key key--${key}"></span>${escapeHtml(name)}`);

	const isMarked = nodes.some(({ marks }) => marks?.some((line) => line.change));
	const chips = [
		...Object.entries(names)
			.filter(([kind]) => kinds.has(kind))
			.map(([kind, name]) => chip(kind, name)),
		...Object.entries(ARROW_NAMES)
			.filter(([change]) => changes.has(change))
			.map(([change, name]) => chip(`arrow key--${change === 'added' ? 'added' : 'dropped'}`, name)),
	];
	const marks =
		'<span class="muted"><strong class="removed">−</strong> is taken out at that stage, <strong class="added">+</strong> is put in</span>';

	return `<div class="row colours">${chips.join('')}${isMarked ? marks : ''}</div>`;
}

/** Returns the graph with a mark on the boxes where the data starts and ends, if the flow has them. */
function markEnds(graph, ends = {}) {
	const nodes = graph.nodes.map((node) => {
		const end = ['start', 'end'].find((name) => ends[name] === node.id);

		return end ? { ...node, end } : node;
	});

	return { ...graph, nodes };
}

/**
 * Returns the steps that each record takes. A step that has to do with none of them stays with the first record, so that
 * every step is on the page.
 */
function shareSteps(walk, scenes) {
	const isLost = (step) => !scenes.some(({ takes }) => takes(step));

	return scenes.map(({ takes }, scene) => walk.filter((step) => takes(step) || (scene === 0 && isLost(step))));
}

/**
 * Compares what each record is at each place and where it goes, and returns the comparison with the position among its picks
 * of each step, and what happens to a record there.
 */
function compareData(pr, data, { scenes, story }) {
	const { records = [], walk, ends } = data;
	const named = {
		before: markEnds(nameArrows(data.before, records), ends),
		after: markEnds(nameArrows(data.after, records), ends),
	};
	const steps = shareSteps(walk, scenes);
	const ways = scenes.map(({ fill, tell, holds, start, label }, scene) => ({
		...fill(named),
		walk: steps[scene],
		explain: (step, edges, said) => {
			const told = tell(step);

			return `${told}${told ? '<p class="muted">For every record:</p>' : ''}${said}${renderCarried(edges, records)}`;
		},
		holds,
		start,
		label,
	}));
	const boxes = new Set([...data.before.nodes, ...data.after.nodes].map(({ id }) => id)).size;
	const placeOf = (step) => {
		const scene = steps.findIndex((taken) => taken.includes(step));
		const before = steps.slice(0, scene).reduce((count, taken) => count + taken.length + boxes, 0);

		return { index: before + steps[scene].indexOf(step), told: scenes[scene].tell(step) };
	};
	const { style, html } = compareGraphs(pr, {
		view: DATA_VIEW,
		label: 'How data flows',
		ways,
		asText: (merged) =>
			`${story}${renderDestinations(merged, records)}${renderFold('Every box and arrow', renderSidesAsText(markSides(named)))}`,
	});

	return { style, html, places: walk.map(placeOf) };
}

/** Compares the parts. A step moves the data along with it only where it names a step of the data. */
function compareParts(pr, { title, before, after, walk }, data, flow) {
	const placeOf = ({ dataStep }) => (flow && dataStep ? flow.places[dataStep - 1] : null);
	const explain = (step, _edges, said) => {
		const place = placeOf(step);

		return `${said}${place ? renderLinkedStep(data.walk[step.dataStep - 1], { view: DATA_VIEW, ...place }) : ''}`;
	};
	const followed = walk.map((step) => ({ ...step, follows: placeOf(step)?.index }));

	return compareGraphs(pr, {
		view: 'parts',
		label: title,
		ways: [{ before, after, walk: followed, explain }],
		follower: flow ? DATA_VIEW : undefined,
		asText: () => renderSidesAsText(markSides({ before, after })),
	});
}

/** Renders all that the page says about the data. */
function renderFlow({ summary, records = [] }, flow, { comes, added }) {
	const told = renderSection(
		'How the data flows',
		`<p>${inlineCode(summary)}</p><p>${escapeHtml(comes)}</p>${renderSynthetic('These records were written for this page. What happens to each one, and every reason, is from a run of the code of both commits.')}${flow.html}`,
		{ id: RECORDED },
	);

	return told + renderDataChanges(records) + added;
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
	const flow = recorded ? compareData(pr, data, recorded) : null;
	const parts = compareParts(pr, { title, before, after, walk }, data, flow);
	const shown = [parts, ...(flow ? [flow] : [])];

	return renderPage(pr, {
		kind: 'Architecture',
		heading: title,
		summary,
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
		body: `${renderPoints({ before, after })}${renderSection('How the parts connect', `<p class="muted">Before is the code without this pull request. After is the code with it.</p>${parts.html}`)}${flow ? renderFlow(data, flow, recorded) : ''}`,
		notes: recorded?.notes,
		making: describeMaking(pr, recorded?.making),
	});
}
