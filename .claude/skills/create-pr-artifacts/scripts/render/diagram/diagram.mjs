// Lays out a small graph in layers and draws it as inline SVG, with the same content as text for anyone
// who does not see the picture. Two versions of a graph share one layout, so that what both have stays in place.
import { around, byCorner } from '../../lib/core/rectangles.mjs';
import { withoutBackticks } from '../../lib/core/text/code-span.mjs';
import { roomOf } from '../../lib/core/text/text-room.mjs';
import { SHAPES } from '../../lib/pull-request/shapes.mjs';
import { renderViewer } from '../parts/viewer.mjs';
import { escapeHtml, inlineCode } from '../text/html.mjs';
import { framesOf, nameAreaOf } from './boundaries.mjs';
import { BOX_STYLE, drawBox, markOf, saysKind, sizeOfBox, wrap } from './box.mjs';
import { layOut } from './layout.mjs';
import { renderLines } from './sample.mjs';
import { SHAPE_STYLE, insetOf, round } from './shapes.mjs';
import { ZOOMABLE, ZOOM_BUTTONS, ZOOM_STYLE } from './zoom.mjs';

/**
 * A box of a diagram.
 *
 * @typedef {object} DiagramNode
 * @property {string} id Unique name that edges refer to.
 * @property {string} label A few words.
 * @property {string} [detail] What it does, in a few more words.
 * @property {'new' | 'changed' | 'affected' | 'context' | 'removed'} kind How the pull request affects it. The code of an
 *     affected one stays, and its result differs.
 * @property {string} shape What it is, as a key of {@link SHAPES}.
 * @property {string} [group] The boundary it is in, which is the same in every version.
 * @property {import('./sample.mjs').SampleLine[]} [marks] Lines of the data that a run recorded there, with their marks.
 * @property {'start' | 'end'} [end] Whether data enters the flow there, or its result comes out.
 * @property {string} [mark] Words that say so in the box, in place of those of its kind.
 */

/**
 * An arrow between two boxes.
 *
 * @typedef {object} DiagramEdge
 * @property {string} from The box it leaves.
 * @property {string} to The box it leads to.
 * @property {string} [label] Words on it.
 * @property {string} [record] What it carries. Arrows that carry different records are different arrows.
 * @property {'added' | 'removed'} [change] Whether only one side of a comparison has it.
 * @property {{ number: number, is: string, sign: string }} [token] The record that goes along it, with what happens to it at
 *     the end.
 */

/**
 * A diagram. Every edge joins two different nodes, and every group has a frame around its nodes.
 *
 * @typedef {{ nodes: DiagramNode[], edges: DiagramEdge[], groups?: { id: string, label: string }[] }} Graph
 */

/**
 * The boxes and arrows of two versions of a graph, one entry for what both have. The picture of a version marks each
 * with a class that holds its position in these lists: `n0` for the first box and `e0` for the first arrow.
 *
 * @typedef {object} Merged
 * @property {{ id: string, faces: (DiagramNode | null)[] }[]} nodes Each box before and after, `null` where absent.
 * @property {{ from: string, to: string, faces: (DiagramEdge | null)[] }[]} edges Each arrow before and after.
 */

/** The most characters in a line of the words on an arrow. */
const EDGE_LABEL_CHARS = 15;

/** Other places for words where the usual one has no room, as shares of the way through a gap. */
const OTHER_PLACES = [0.5, 0.32, 0.68, 0.15, 0.85];

/** How far words move at a time to get clear, in pixels, and how often in each direction. */
const SHIFT = 4;
const SHIFTS = 18;

/** How many points of the way through a gap words keep clear of on another arrow. */
const ARROW_POINTS = 48;

/** Width in pixels of the content of a page. A diagram that is wider scrolls. */
const PAGE_WIDTH = 1038;

/** Room around a diagram for the width of its lines, and for the tabs of a module at its left edge, in pixels. */
const LINE_ROOM = 6;

/**
 * Returns the version of a box or an arrow that a text names: the one after the change, or else the one before.
 *
 * @template T
 * @param {{ faces: (T | null)[] }} item The box or the arrow, before and after.
 * @returns {T} That version.
 */
export const shownFace = ({ faces: [before, after] }) => after ?? before;

/** Returns the label of the box with an `id`. */
export const labelOf = (nodes, id) => shownFace(nodes.find((node) => node.id === id)).label;

/** Style of the diagram and of its description as text. A page that is narrower than a diagram scrolls it. */
export const DIAGRAM_STYLE = `${SHAPE_STYLE}${BOX_STYLE}${ZOOM_STYLE}
.diagram{overflow:auto;max-height:82vh;border:1px solid var(--line);border-radius:8px;background:var(--inset);padding:12px}
.drawing{display:block;margin:auto;font:13px system-ui,sans-serif}
.link{fill:none;stroke:var(--muted);stroke-width:1.5}
.link--added{stroke:var(--new);stroke-width:2}
.link--removed{stroke:var(--removed);stroke-width:2;stroke-dasharray:5 3}
.tip{fill:var(--muted);fill:context-stroke}
.frame{fill:none;stroke:var(--muted);stroke-width:1.2;stroke-dasharray:2 4;stroke-linecap:round}
.frame-name rect{fill:var(--inset)}
.frame-name text{fill:var(--muted);font-size:13px;font-weight:650}
.words rect{fill:var(--inset)}
.token{visibility:hidden;offset-rotate:0deg;offset-distance:88%}
.token circle{fill:var(--card);stroke:var(--accent);stroke-width:2}
.token text{fill:var(--fg);font-size:13px;font-weight:700;text-anchor:middle}
.token--altered .end circle{stroke:var(--changed)}.token--altered .end text{fill:var(--changed)}
.token--new .end circle{stroke:var(--new)}.token--new .end text{fill:var(--new)}
.token--refused .end circle{stroke:var(--worse)}.token--refused .end text{fill:var(--worse)}
.token--left .end circle{stroke:var(--removed)}.token--left .end text{fill:var(--removed)}
@keyframes travel{from{offset-distance:0%}}
@keyframes arrive{from,85%{opacity:0}}
@media (prefers-reduced-motion:no-preference){.token{animation:var(--travel,none) 1.4s ease-in-out}.token .end{animation:var(--arrive,none) 1.6s}}
@media print{.token{display:none!important}}
.words text{fill:var(--fg);font-size:13px}
.as-text{margin-top:8px;font-size:13px}
.as-text ul{padding-left:20px;margin-top:6px}
`;

/**
 * Gives each arrow a key that an arrow of the other graph shares when both stand for the same one. Arrows with the same
 * ends and record are paired by their words first, and then in order.
 */
function keyArrows(graphs) {
	const [first] = graphs;
	const endsOf = ({ from, to, record }) => JSON.stringify([from, to, record]);
	const wordsAt = new Map();

	for (const edge of first.edges) {
		wordsAt.set(endsOf(edge), [...(wordsAt.get(endsOf(edge)) ?? []), edge.label]);
	}

	return graphs.map(({ edges }) => {
		const keys = [];
		const takeFirst = (edge, index, places) => {
			keys[index] ??= places.map((place) => `${endsOf(edge)}${place}`).find((key) => !keys.includes(key));
		};

		edges.forEach((edge, index) => {
			const words = wordsAt.get(endsOf(edge)) ?? [];

			takeFirst(
				edge,
				index,
				[...words.keys()].filter((place) => words[place] === edge.label),
			);
		});
		edges.forEach((edge, index) => takeFirst(edge, index, [...edges.keys()]));

		return keys;
	});
}

/**
 * Lays versions of a graph over each other. A node or edge of the result holds one face per version, which is
 * null where that version does not have it.
 */
function stack(graphs) {
	const nodes = new Map();
	const edges = new Map();
	const add = (map, key, item, version, face) => {
		if (!map.has(key)) {
			map.set(key, { ...item, faces: graphs.map(() => null) });
		}

		map.get(key).faces[version] = face;
	};

	const keys = keyArrows(graphs);

	graphs.forEach((graph, version) => {
		graph.nodes.forEach((node) => add(nodes, node.id, { id: node.id }, version, node));
		graph.edges.forEach((edge, index) =>
			add(edges, keys[version][index], { from: edge.from, to: edge.to }, version, edge),
		);
	});

	return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/**
 * Returns how far along its arrow an edge's words go: half way on an arrow that leads right, where they fill the gap
 * between the boxes, and where the arrows beside it are apart on one that leads down.
 */
function wordsAt({ from, to }, edges, direction) {
	const fansOut = edges.filter((edge) => edge.from === from).length > 1;
	const fansIn = edges.filter((edge) => edge.to === to).length > 1;

	if (direction === 'right' || fansOut === fansIn) {
		return 0.5;
	}

	return fansOut ? 0.68 : 0.32;
}

/** Returns the point at a distance from the middle of a cell, in the direction in which arrows lead. */
const pointFrom = ({ direction }, { x, y }, distance) => (direction === 'down' ? [x, y + distance] : [x + distance, y]);

/**
 * Returns the gaps between layers that an arrow crosses, each as the points where it enters and leaves, in the order in
 * which the arrow passes them.
 */
function gapsOf({ turned, route }, layout) {
	const stops = route.map((id) => layout.cells.get(id));
	const gaps = stops
		.slice(1)
		.map((cell, index) => [
			pointFrom(layout, stops[index], stops[index].thickness / 2),
			pointFrom(layout, cell, -cell.thickness / 2),
		]);

	return turned ? gaps.map((gap) => gap.toReversed()).reverse() : gaps;
}

/**
 * Returns an arrow's path. It bends only in the gaps between layers, because boxes are beside it in a layer. `insetAt`
 * says how far inside a cell the middle of its side is.
 */
function drawPath(arrow, layout, insetAt) {
	const isDown = layout.direction === 'down';
	const [from, to] = [arrow.route[0], arrow.route.at(-1)].map((id) => layout.cells.get(id));
	const halfOf = (cell) => (isDown ? cell.height : cell.width) / 2;
	const { right, bottom } = insetAt(from);
	const ends = [
		pointFrom(layout, from, halfOf(from) - (isDown ? bottom : right)),
		pointFrom(layout, to, -halfOf(to)),
	];
	const [start, end] = arrow.turned ? ends.toReversed() : ends;
	const points = [start, ...gapsOf(arrow, layout).flat(), end].map((point) => point.map(round));
	// A piece of no length at the end would leave the tip of the arrow without a direction.
	const [first, ...rest] = points.filter((point, index) => point.join() !== points[index - 1]?.join());
	let path = `M${first.join(' ')}`;
	let previous = first;

	for (const point of rest) {
		const middle = isDown ? (previous[1] + point[1]) / 2 : (previous[0] + point[0]) / 2;
		const bend = isDown
			? [
					[previous[0], middle],
					[point[0], middle],
				]
			: [
					[middle, previous[1]],
					[middle, point[1]],
				];

		path += ` C${[...bend, point].map((pair) => pair.map(round).join(' ')).join(',')}`;
		previous = point;
	}

	return path;
}

/** Returns the point `at` of the way through a gap that an arrow crosses. */
function pointIn([a, b], layout, at) {
	// The curve of the arrow at `at`. Both of its bends are half way along, level with the end they are nearer to.
	const nearA = (1 - at) ** 3;
	const nearB = at ** 3;
	const across = (one, other) => one + (other - one) * (nearB + 3 * (1 - at) * at ** 2);
	const along = (one, other) => one * nearA + ((one + other) / 2) * (1 - nearA - nearB) + other * nearB;

	return layout.direction === 'down'
		? [across(a[0], b[0]), along(a[1], b[1])]
		: [along(a[0], b[0]), across(a[1], b[1])];
}

/** Returns the points of an arrow where its words can go: `at` of the way through its middle gap first. */
function pointsFor(arrow, layout, at) {
	const gaps = gapsOf(arrow, layout);
	const middle = Math.floor((gaps.length - 1) / 2);

	return gaps
		.map((gap, index) => ({ gap, away: Math.abs(index - middle) }))
		.toSorted((one, other) => one.away - other.away)
		.flatMap(({ gap }) => [at, ...OTHER_PLACES].map((place) => pointIn(gap, layout, place)));
}

/** Returns the points along an arrow that the words of another keep clear of. */
const pointsAlong = (arrow, layout) =>
	gapsOf(arrow, layout).flatMap((gap) =>
		Array.from({ length: ARROW_POINTS + 1 }, (_, index) => {
			const [x, y] = pointIn(gap, layout, index / ARROW_POINTS);

			return { x, y, width: 4, height: 4 };
		}),
	);

/** Returns the size of an arrow's words. */
function sizeOfWords(label) {
	const lines = wrap(label, EDGE_LABEL_CHARS);

	return { width: Math.max(...lines.map((line) => roomOf(line))) * 7.1 + 10, height: lines.length * 15 + 5 };
}

/**
 * Finds a place near one of the points of an arrow for the longest of its words, clear of the words already placed, and of
 * boxes, the names of boundaries and other arrows where there is room.
 */
function placeWords(labels, points, placed, { boxes, names, others }) {
	const sizes = labels.map(sizeOfWords);
	const width = Math.max(...sizes.map((size) => size.width));
	const height = Math.max(...sizes.map((size) => size.height));
	const isClearOf = (items, [x, y]) =>
		items.every(
			(other) =>
				Math.abs(other.x - x) >= (other.width + width) / 2 ||
				Math.abs(other.y - y) >= (other.height + height) / 2,
		);
	const spots = points.flatMap(([x, y]) =>
		Array.from({ length: SHIFTS * 2 + 1 }, (_, index) => {
			const distance = Math.ceil(index / 2) * SHIFT;

			return [x, y + (index % 2 === 0 ? -distance : distance)];
		}),
	);
	const free = spots.filter((spot) => isClearOf(placed, spot));
	const clear = free.filter((spot) => isClearOf(boxes, spot));
	const unnamed = clear.filter((spot) => isClearOf(names, spot));
	const [x, y] = unnamed.find((spot) => isClearOf(others, spot)) ?? unnamed[0] ?? clear[0] ?? free[0] ?? points[0];
	const place = { x, y, width, height };

	placed.push(place);

	return place;
}

/** Draws the record that goes along an arrow: its number, and what happens to it where it arrives. */
function drawToken({ number, is, sign }, path, index) {
	return `<g class="token token--${is} e${index}" style="offset-path:path('${path}')" aria-hidden="true"><circle r="12"/><text y="4.5">${number}</text><g class="end" transform="translate(25 0)"><circle r="12"/><text y="4.5">${escapeHtml(sign)}</text></g></g>`;
}

/** Draws an arrow's words on a background. */
function drawWords(label, { x, y }, index) {
	const { width, height } = sizeOfWords(label);
	const text = wrap(label, EDGE_LABEL_CHARS).map(
		(line, index) =>
			`<text text-anchor="middle" x="${round(x)}" y="${round(y - height / 2 + 14 + index * 15)}">${escapeHtml(line)}</text>`,
	);

	return `<g class="words e${index}"><rect x="${round(x - width / 2)}" y="${round(y - height / 2)}" width="${round(width)}" height="${height}" rx="4"/>${text.join('')}</g>`;
}

/** Draws the frame of a boundary. */
function drawFrame({ x, y, width, height }) {
	return `<rect class="frame" x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="10"/>`;
}

/** Draws the name of a boundary on a background, which keeps it readable where an arrow passes behind it. */
function drawFrameName(frame, label) {
	const name = withoutBackticks(label);
	const { x, y, width, height } = byCorner(nameAreaOf(frame, name));

	return `<g class="frame-name"><rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${height}" rx="4"/><text x="${round(x + 4)}" y="${round(y + 12)}">${escapeHtml(name)}</text></g>`;
}

/**
 * Draws each version of a graph on one layout, and returns one SVG per version, the least width of each, and the graph.
 * `asText` says where the same content is as text.
 */
function draw(versions, direction, { attributesOf = () => '', asText = 'The same content follows as text.' } = {}) {
	const { nodes, edges } = stack(versions.map(({ graph }) => graph));
	const labelsOf = ({ faces }) => faces.flatMap((face) => face?.label || []);
	const layout = layOut(nodes, edges, {
		direction,
		labelled: edges.some((edge) => labelsOf(edge).length > 0),
		sizeOf: sizeOfBox,
	});
	const { cells, routes, size } = layout;
	const boxes = nodes.map(({ id }) => cells.get(id));
	const frames = framesOf(boxes);
	const names = versions.flatMap(({ graph: { groups = [] } }) =>
		groups.map(({ id, label }) => nameAreaOf(frames.get(id), withoutBackticks(label))),
	);
	const placed = [];
	const ways = routes.map((route) => pointsAlong(route, layout));
	const places = edges.map((edge, index) => {
		const labels = labelsOf(edge);
		const points = pointsFor(routes[index], layout, wordsAt(edge, edges, layout.direction));

		return labels.length > 0
			? placeWords(labels, points, placed, {
					boxes,
					names,
					others: ways.filter((_, other) => other !== index).flat(),
				})
			: null;
	});

	// Words on an arrow beside the outermost box, and the frame around it, can reach past it.
	const drawing = around([{ x: 0, y: 0, ...size }, ...placed.map(byCorner), ...frames.values()]);
	const [left, top] = [drawing.x - LINE_ROOM, drawing.y - LINE_ROOM];
	const width = Math.ceil(drawing.width + LINE_ROOM * 2);
	const height = Math.ceil(drawing.height + LINE_ROOM * 2);

	const pictures = versions.map(({ graph, id, title }, version) => {
		const insetAt = ({ node }) => insetOf(node?.faces[version]?.shape ?? 'process');
		const paths = edges.map(({ faces }, index) =>
			faces[version] ? drawPath(routes[index], layout, insetAt) : null,
		);
		const arrows = edges.map(({ faces }, index) =>
			faces[version]
				? `<path class="link${faces[version].change ? ` link--${faces[version].change}` : ''} e${index}" d="${paths[index]}" marker-end="url(#${id}-tip)"/>`
				: '',
		);
		const tokens = edges.map(({ faces }, index) =>
			faces[version]?.token ? drawToken(faces[version].token, paths[index], index) : '',
		);
		const { groups = [] } = graph;
		const outlines = groups.map(({ id }) => drawFrame(frames.get(id)));
		const labels = groups.map(({ id, label }) => drawFrameName(frames.get(id), label));
		const drawn = nodes.map((node, index) =>
			node.faces[version]
				? drawBox(node, version, cells.get(node.id), { index, attributes: attributesOf(index) })
				: '',
		);
		const words = edges.map(({ faces }, index) =>
			faces[version]?.label ? drawWords(faces[version].label, places[index], index) : '',
		);

		return `<svg class="drawing" style="--w:${width}" viewBox="${round(left)} ${round(top)} ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(title)}. ${escapeHtml(asText)}"><defs><marker id="${id}-tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path class="tip" d="M0 0 8 4 0 8z"/></marker></defs>${outlines.join('')}${arrows.join('')}${labels.join('')}${drawn.join('')}${words.join('')}${tokens.join('')}</svg>`;
	});

	return { pictures, width, height, nodes, edges };
}

/**
 * Renders a graph as a picture that zooms, followed by the same content as text.
 *
 * @param {Graph} graph The graph.
 * @param {object} options
 * @param {string} options.id Prefix that keeps names unique on the page.
 * @param {string} options.title What the diagram shows, for a screen reader.
 * @param {boolean} [options.isNarrow] Whether arrows lead where the picture is the narrowest. By default, they lead right
 *     when that fits the page.
 * @returns {string} HTML.
 */
export function renderDiagram(graph, { id, title, isNarrow = false }) {
	const drawn = (direction) => draw([{ graph, id, title }], direction);
	const usual = isNarrow ? drawn('right') : drawn();
	const drawings = isNarrow || usual.width > PAGE_WIDTH ? [usual, drawn('down')] : [usual];
	const [{ pictures }] = drawings.toSorted((one, other) => one.width - other.width);

	const picture = `<div class="diagram" tabindex="0" role="group" aria-label="${escapeHtml(title)}">${pictures[0]}</div>`;

	return `${renderViewer(ZOOM_BUTTONS, picture, ZOOMABLE)}<details class="as-text"><summary>Read this diagram as text</summary>${listGraph([graph])}</details>`;
}

/**
 * Draws a graph before and after a change. Both pictures have the same size, and a box or arrow that is in both
 * is at the same place in both.
 *
 * @param {Graph} before The graph before.
 * @param {Graph} after The graph after.
 * @param {object} [options]
 * @param {string} [options.id] Prefix that keeps names unique on a page with more than one comparison.
 * @param {(index: number) => string} [options.attributesOf] Returns attributes for the box at a position, each with a
 *     space before it.
 * @param {string} [options.asText] Says where the same content is as text.
 * @returns {{ before: string, after: string, width: number, height: number } & Merged} Each picture as SVG, the size of one
 *     in pixels, and what the pictures show.
 */
export function drawBeforeAndAfter(before, after, { id = '', attributesOf, asText } = {}) {
	const {
		pictures: [older, newer],
		...rest
	} = draw(
		[
			{ graph: before, id: `${id}before`, title: 'Before the change' },
			{ graph: after, id: `${id}after`, title: 'After the change' },
		],
		'down',
		{ attributesOf, asText },
	);

	return { before: older, after: newer, ...rest };
}

/**
 * Marks each arrow that only one side has.
 *
 * @param {Graph} before The graph before.
 * @param {Graph} after The graph after.
 * @returns {{ before: Graph, after: Graph }} The same graphs, with `change` on each of those arrows.
 */
export function markArrows(before, after) {
	const [older, newer] = keyArrows([before, after]);
	const markWith = (graph, keys, others, change) => ({
		...graph,
		edges: graph.edges.map((edge, index) => (others.includes(keys[index]) ? edge : { ...edge, change })),
	});

	return { before: markWith(before, older, newer, 'removed'), after: markWith(after, newer, older, 'added') };
}

/** Returns text with its first letter in lower case. */
function lowerFirst(text) {
	return text[0].toLowerCase() + text.slice(1);
}

/**
 * Names what replaced each part, and what each part replaced. A part that takes the place of another has its `id`.
 *
 * @param {Graph} before The graph before.
 * @param {Graph} after The graph after.
 * @returns {{ before: Graph, after: Graph }} The same graphs, with a mark on each replaced or replacing box.
 */
export function markReplacements(before, after) {
	const markWith = (graph, kind, other, otherKind, words) => ({
		...graph,
		nodes: graph.nodes.map((node) => {
			const match = other.nodes.find(({ id }) => id === node.id);

			return node.kind === kind && match?.kind === otherKind
				? { ...node, mark: `${words} ${match.label}` }
				: node;
		}),
	});

	return {
		before: markWith(before, 'removed', after, 'new', 'Replaced by'),
		after: markWith(after, 'new', before, 'removed', 'Replaces'),
	};
}

/**
 * Lists the boxes and arrows of one version of a graph as text.
 *
 * @param {Graph[]} graphs The graph before and after, or the only one.
 * @param {number} [version] Position of the version to list.
 * @param {(item: DiagramNode | DiagramEdge) => boolean} [isShown] Whether a box or an arrow is in the list. By default, all
 *     are.
 * @returns {string} HTML, which is empty where the list has nothing.
 */
export function listGraph(graphs, version = 0, isShown = () => true) {
	const { nodes, edges, groups = [] } = graphs[version];
	const name = new Map(nodes.map(({ id, label }) => [id, label]));
	const boundary = new Map(groups.map(({ id, label }) => [id, label]));
	const boxes = nodes.filter(isShown).map((node) => {
		const faces = graphs.map((graph) => graph.nodes.find(({ id }) => id === node.id) ?? null);
		const says = markOf(node) && (node.kind === 'context' || saysKind(faces, version));
		const facts = [
			SHAPES[node.shape].name.toLowerCase(),
			...(node.end ? [`the ${node.end}`] : []),
			...(node.group ? [`in ${boundary.get(node.group)}`] : []),
			...(says ? [lowerFirst(markOf(node))] : []),
		];
		const sample = node.marks ? renderLines(node.marks) : '';

		return `<li><strong>${inlineCode(node.label)}</strong> (${inlineCode(facts.join(', '))})${node.detail ? `: ${inlineCode(node.detail)}` : ''}${sample}</li>`;
	});
	const arrows = edges
		.filter(isShown)
		.map(
			({ from, to, label, change }) =>
				`<li>${inlineCode(name.get(from))} → ${inlineCode(name.get(to))}${change ? ` (${change} by this PR)` : ''}${label ? `: ${inlineCode(label)}` : ''}</li>`,
		);

	return boxes.length + arrows.length > 0 ? `<ul>${boxes.join('')}${arrows.join('')}</ul>` : '';
}
