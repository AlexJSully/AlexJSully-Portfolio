// Lays out a small graph in layers and draws it as inline SVG, with the same content as text for anyone
// who does not see the picture. Two versions of a graph share one layout, so that what both have stays in place.
import { escapeHtml, inlineCode } from './page.mjs';

/**
 * A box of a diagram.
 *
 * @typedef {object} DiagramNode
 * @property {string} id Unique name that edges refer to.
 * @property {string} label A few words.
 * @property {string} [detail] What it does, in a few more words.
 * @property {'new' | 'changed' | 'context' | 'removed'} kind How the pull request affects it.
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
 */

/** @typedef {{ nodes: DiagramNode[], edges: DiagramEdge[] }} Graph Every edge joins two different nodes. */

/**
 * The boxes and arrows of two versions of a graph, one entry for what both have. The picture of a version marks each
 * with a class that holds its position in these lists: `n0` for the first box and `e0` for the first arrow.
 *
 * @typedef {object} Merged
 * @property {{ id: string, faces: (DiagramNode | null)[] }[]} nodes Each box before and after, `null` where absent.
 * @property {{ from: string, to: string, faces: (DiagramEdge | null)[] }[]} edges Each arrow before and after.
 */

/** Width of a box, in pixels. */
const NODE_WIDTH = 178;

/** The most characters in a line of a box's name, of its detail, and of the words on an arrow. */
const LABEL_CHARS = 21;
const DETAIL_CHARS = 26;
const EDGE_LABEL_CHARS = 15;

/** Height of a line of text, and the space between a box's edge and its text, in pixels. */
const LINE = 16;
const PADDING = 11;

/** Space between two boxes of one layer, and between two layers with and without words on their arrows. */
const SIBLING_GAP = 22;
const LAYER_GAP = { right: { plain: 54, labelled: 118 }, down: { plain: 46, labelled: 74 } };

/** Width a virtual node takes, which is where a long arrow passes between boxes. */
const LANE = 26;

/** How many passes over the layers order the boxes, and how many more line them up. The direction alternates. */
const SWEEPS = 6;

/** How far words move at a time to get clear, in pixels, and how often in each direction. */
const SHIFT = 4;
const SHIFTS = 18;

/** The smallest a diagram is drawn, as a share of its full size. A narrower page scrolls it. */
const LEAST_SCALE = 0.72;

/** What each kind is called in the legend. `context` boxes carry no mark. */
export const KIND_NAMES = {
	new: 'Added by this PR',
	changed: 'Changed by this PR',
	removed: 'Removed by this PR',
	context: 'Not changed',
};

/** Returns the words that say how the pull request affects a box. */
export const markOf = ({ kind, mark }) => mark ?? KIND_NAMES[kind];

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

/** Style of the diagram and of its description as text. */
export const DIAGRAM_STYLE = `
.diagram{overflow-x:auto;border:1px solid var(--line);border-radius:8px;background:var(--inset);padding:12px}
.drawing{display:block;margin:auto;height:auto;font:13px system-ui,sans-serif}
.box rect{fill:var(--card);stroke:var(--muted);stroke-width:1}
.box text{fill:var(--fg)}
.box .name{font-weight:650}
.box .what{fill:var(--muted);font-size:11.5px}
.box .mark{font-size:10.5px;font-weight:700}
.box--new rect{fill:var(--green-bg);stroke:var(--green);stroke-width:1.5}
.box--new .mark{fill:var(--green)}
.box--changed rect{fill:var(--accent-bg);stroke:var(--accent);stroke-width:1.5}
.box--changed .mark{fill:var(--accent)}
.box--removed rect{fill:var(--red-bg);stroke:var(--red);stroke-width:1.5;stroke-dasharray:5 3}
.box--removed .mark{fill:var(--red)}
.box--new .what,.box--changed .what,.box--removed .what{fill:var(--fg)}
.link{fill:none;stroke:var(--muted);stroke-width:1.5}
.link--added{stroke:var(--green);stroke-width:2}
.link--removed{stroke:var(--red);stroke-width:2;stroke-dasharray:5 3}
.tip{fill:var(--muted);fill:context-stroke}
.words rect{fill:var(--inset)}
.words text{fill:var(--fg);font-size:11.5px}
.as-text{margin-top:8px;font-size:13px}
.as-text ul{padding-left:20px;margin-top:6px}
`;

/** Splits a word longer than `width`, after a separator or before a capital where it has one. */
function splitWord(word, width) {
	if (word.length <= width) {
		return [word];
	}

	const breaks = [...word.matchAll(/[/_.:-](?=.)|[a-z0-9](?=[A-Z])/g)].map(({ index }) => index + 1);
	const at = breaks.findLast((index) => index <= width) ?? width;

	return [word.slice(0, at), ...splitWord(word.slice(at), width)];
}

/** Breaks text into lines of at most `width` characters, splitting a longer word. */
function wrap(text, width) {
	const lines = [''];

	for (const word of text.split(/\s+/).flatMap((part) => splitWord(part, width))) {
		const joined = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;

		if (joined.length <= width) {
			lines[lines.length - 1] = joined;
		} else {
			lines.push(word);
		}
	}

	return lines;
}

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

/** Returns the edges with each one that closes a cycle turned around, so that layers can be assigned. */
function withoutCycles(nodes, edges) {
	const state = new Map();
	const turned = new Set();
	const visit = (id) => {
		state.set(id, 'open');

		for (const edge of edges.filter(({ from }) => from === id)) {
			if (state.get(edge.to) === 'open') {
				turned.add(edge);
			} else if (!state.has(edge.to)) {
				visit(edge.to);
			}
		}

		state.set(id, 'done');
	};

	nodes.forEach(({ id }) => state.has(id) || visit(id));

	return edges.map((edge) => ({
		edge,
		turned: turned.has(edge),
		from: turned.has(edge) ? edge.to : edge.from,
		to: turned.has(edge) ? edge.from : edge.to,
	}));
}

/** Puts each node one layer after the last node that leads to it. */
function assignLayers(nodes, links) {
	const layerOf = new Map();
	const find = (id) => {
		if (!layerOf.has(id)) {
			const sources = links.filter(({ to }) => to === id).map(({ from }) => find(from) + 1);

			layerOf.set(id, Math.max(0, ...sources));
		}

		return layerOf.get(id);
	};

	nodes.forEach(({ id }) => find(id));

	return layerOf;
}

/** Splits a link that spans several layers into one piece per layer, passing through virtual cells. */
function buildCells(nodes, links, layerOf) {
	const cells = new Map(nodes.map((node) => [node.id, { id: node.id, node, layer: layerOf.get(node.id) }]));
	const routes = links.map(({ edge, turned, from, to }, index) => {
		const route = [from];

		for (let layer = layerOf.get(from) + 1; layer < layerOf.get(to); layer += 1) {
			const id = `lane:${index}:${layer}`;

			cells.set(id, { id, layer });
			route.push(id);
		}

		return { edge, turned, route: [...route, to] };
	});
	const layers = [];

	for (const cell of cells.values()) {
		(layers[cell.layer] ??= []).push(cell);
	}

	return { cells, layers, routes };
}

/** Orders each layer by the average position of its neighbours, which reduces crossings. */
function orderLayers({ cells, layers, routes }) {
	for (const { route } of routes) {
		route.slice(1).forEach((id, index) => {
			(cells.get(id).before ??= []).push(cells.get(route[index]));
			(cells.get(route[index]).after ??= []).push(cells.get(id));
		});
	}

	const place = () =>
		layers.forEach((layer) => layer.forEach((cell, index) => (cell.order = index - layer.length / 2)));

	place();

	for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
		const side = sweep % 2 === 0 ? 'before' : 'after';

		for (const layer of sweep % 2 === 0 ? layers : layers.toReversed()) {
			const target = new Map(
				layer.map((cell) => [cell, average(cell[side]?.map(({ order }) => order)) ?? cell.order]),
			);

			layer.sort((a, b) => target.get(a) - target.get(b));
			layer.forEach((cell, index) => (cell.order = index - layer.length / 2));
		}
	}
}

/** Returns the mean, or undefined for a missing or empty list. */
function average(values) {
	return values?.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
}

/** Returns the lines of text in a box, each with its style. The mark is last, so that it moves no other line. */
function rowsOf(node) {
	const { label, detail, kind } = node;

	return [
		...wrap(label, LABEL_CHARS).map((line) => ['name', line]),
		...(detail ? wrap(detail, DETAIL_CHARS) : []).map((line) => ['what', line]),
		...(kind === 'context' ? [] : wrap(markOf(node), DETAIL_CHARS)).map((line) => ['mark', line]),
	];
}

/** Gives every cell its size and position. `across` is the direction in which a layer extends. */
function position(layers, direction, labelled) {
	const isDown = direction === 'down';
	const gap = LAYER_GAP[direction][labelled ? 'labelled' : 'plain'];

	for (const cell of layers.flat()) {
		const rows = Math.max(0, ...(cell.node?.faces ?? []).map((face) => (face ? rowsOf(face).length : 0)));

		cell.width = cell.node || !isDown ? NODE_WIDTH : LANE;
		cell.height = cell.node ? rows * LINE + PADDING * 2 - 4 : LANE;
	}

	const extent = (cell) => (isDown ? cell.width : cell.height);
	const depth = (cell) => (isDown ? cell.height : cell.width);

	let along = 0;

	for (const layer of layers) {
		const thickness = Math.max(...layer.map(depth));

		layer.forEach((cell) => {
			cell.along = along + thickness / 2;
		});
		along += thickness + gap;
		pack(
			layer,
			extent,
			layer.map(() => 0),
		);
	}

	for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
		const side = sweep % 2 === 0 ? 'before' : 'after';

		for (const layer of sweep % 2 === 0 ? layers : layers.toReversed()) {
			pack(
				layer,
				extent,
				layer.map((cell) => average(cell[side]?.map(({ across }) => across)) ?? cell.across),
			);
		}
	}

	const start = Math.min(...layers.flat().map((cell) => cell.across - extent(cell) / 2));
	const end = Math.max(...layers.flat().map((cell) => cell.across + extent(cell) / 2));

	for (const cell of layers.flat()) {
		cell.x = isDown ? cell.across - start : cell.along;
		cell.y = isDown ? cell.along : cell.across - start;
	}

	const total = along - gap;

	return isDown ? { width: end - start, height: total } : { width: total, height: end - start };
}

/** Moves the cells of a layer as near to their wanted positions as their sizes and order allow. */
function pack(layer, extent, wanted) {
	const forward = [];

	layer.forEach((cell, index) => {
		const previous = layer[index - 1];
		const least = previous ? forward[index - 1] + (extent(previous) + extent(cell)) / 2 + SIBLING_GAP : -Infinity;

		forward.push(Math.max(wanted[index], least));
	});

	// Pushing only one way drifts to that side, so the whole layer moves back by the mean drift.
	const drift = average(forward.map((value, index) => value - wanted[index]));

	layer.forEach((cell, index) => {
		cell.across = forward[index] - drift;
	});
}

/** Draws a box with its mark, name and detail. `attributes` are added to its group. */
function drawBox(face, { x, y, width, height }, index, attributes) {
	const left = x - width / 2 + PADDING;
	const text = rowsOf(face).map(
		([style, line], index) =>
			`<text class="${style}" x="${round(left)}" y="${round(y - height / 2 + PADDING + 9 + index * LINE)}">${escapeHtml(line)}</text>`,
	);

	return `<g class="box box--${face.kind} n${index}"${attributes}><rect x="${round(x - width / 2)}" y="${round(y - height / 2)}" width="${width}" height="${height}" rx="8"/>${text.join('')}</g>`;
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

/** Returns an arrow's path along its cells, and the point `at` of the way along, where its words go. */
function traceLink({ turned, route }, cells, direction, at) {
	const isDown = direction === 'down';
	const stops = route.map((id) => cells.get(id));
	const points = stops.flatMap((cell, index) => {
		const half = (isDown ? cell.height : cell.width) / 2;
		const enter = isDown ? [cell.x, cell.y - half] : [cell.x - half, cell.y];
		const leave = isDown ? [cell.x, cell.y + half] : [cell.x + half, cell.y];

		return [...(index > 0 ? [enter] : []), ...(index < stops.length - 1 ? [leave] : [])];
	});

	if (turned) {
		points.reverse();
	}

	const [first, ...rest] = points;
	let path = `M${first.map(round).join(' ')}`;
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

	const start = Math.floor((points.length / 2 - 1) / 2) * 2;
	const [a, b] = points.slice(start, start + 2);
	// The curve above at `at`. Both of its bends are half way along, level with the end they are nearer to.
	const nearA = (1 - at) ** 3;
	const nearB = at ** 3;
	const across = (one, other) => one + (other - one) * (nearB + 3 * (1 - at) * at ** 2);
	const along = (one, other) => one * nearA + ((one + other) / 2) * (1 - nearA - nearB) + other * nearB;

	return {
		path,
		point: isDown ? [across(a[0], b[0]), along(a[1], b[1])] : [along(a[0], b[0]), across(a[1], b[1])],
	};
}

/** Returns the size of an arrow's words. */
function sizeOfWords(label) {
	const lines = wrap(label, EDGE_LABEL_CHARS);

	return { width: Math.max(...lines.map((line) => line.length)) * 6.3 + 10, height: lines.length * 14 + 5 };
}

/** Finds a place near a point for the longest of an arrow's words, clear of the words already placed and of boxes. */
function placeWords(labels, [x, y], placed, boxes) {
	const sizes = labels.map(sizeOfWords);
	const width = Math.max(...sizes.map((size) => size.width));
	const height = Math.max(...sizes.map((size) => size.height));
	const isClearOf = (others, top) =>
		others.every(
			(other) =>
				Math.abs(other.x - x) >= (other.width + width) / 2 ||
				Math.abs(other.y - top) >= (other.height + height) / 2,
		);
	const offsets = Array.from({ length: SHIFTS * 2 + 1 }, (_, index) => {
		const distance = Math.ceil(index / 2) * SHIFT;

		return y + (index % 2 === 0 ? -distance : distance);
	});
	const free = offsets.filter((offset) => isClearOf(placed, offset));
	const place = { x, y: free.find((offset) => isClearOf(boxes, offset)) ?? free[0] ?? y, width, height };

	placed.push(place);

	return place;
}

/** Draws an arrow's words on a background. */
function drawWords(label, { x, y }, index) {
	const { width, height } = sizeOfWords(label);
	const text = wrap(label, EDGE_LABEL_CHARS).map(
		(line, index) =>
			`<text text-anchor="middle" x="${round(x)}" y="${round(y - height / 2 + 13 + index * 14)}">${escapeHtml(line)}</text>`,
	);

	return `<g class="words e${index}"><rect x="${round(x - width / 2)}" y="${round(y - height / 2)}" width="${round(width)}" height="${height}" rx="4"/>${text.join('')}</g>`;
}

/** Shortens a coordinate to one decimal. */
function round(value) {
	return Math.round(value * 10) / 10;
}

/** Draws each version of a graph on one layout, and returns one SVG per version, the least width of each, and the graph. */
function draw(versions, direction, attributesOf = () => '') {
	const { nodes, edges } = stack(versions.map(({ graph }) => graph));
	const links = withoutCycles(nodes, edges);
	const layerOf = assignLayers(nodes, links);
	const chosen = direction ?? (Math.max(...layerOf.values()) < 4 ? 'right' : 'down');
	const graph = buildCells(nodes, links, layerOf);
	const labelsOf = ({ faces }) => faces.flatMap((face) => face?.label || []);

	orderLayers(graph);

	const size = position(
		graph.layers,
		chosen,
		edges.some((edge) => labelsOf(edge).length > 0),
	);
	const traced = graph.routes.map((route, index) =>
		traceLink(route, graph.cells, chosen, wordsAt(edges[index], edges, chosen)),
	);
	const placed = [];
	const boxes = nodes.map(({ id }) => graph.cells.get(id));
	const places = traced.map(({ point }, index) => {
		const labels = labelsOf(edges[index]);

		return labels.length > 0 ? placeWords(labels, point, placed, boxes) : null;
	});

	// Words on an arrow beside the outermost box can reach past it.
	const left = Math.min(0, ...placed.map(({ x, width }) => x - width / 2)) - 2;
	const right = Math.max(size.width, ...placed.map(({ x, width }) => x + width / 2)) + 2;
	const top = Math.min(0, ...placed.map(({ y, height }) => y - height / 2)) - 2;
	const bottom = Math.max(size.height, ...placed.map(({ y, height }) => y + height / 2)) + 2;
	const width = Math.ceil(right - left);
	const height = Math.ceil(bottom - top);

	const pictures = versions.map(({ id, title }, version) => {
		const arrows = edges.map(({ faces }, index) =>
			faces[version]
				? `<path class="link${faces[version].change ? ` link--${faces[version].change}` : ''} e${index}" d="${traced[index].path}" marker-end="url(#${id}-tip)"/>`
				: '',
		);
		const drawn = nodes.map(({ id: node, faces }, index) =>
			faces[version] ? drawBox(faces[version], graph.cells.get(node), index, attributesOf(index)) : '',
		);
		const words = edges.map(({ faces }, index) =>
			faces[version]?.label ? drawWords(faces[version].label, places[index], index) : '',
		);

		return `<svg class="drawing" viewBox="${round(left)} ${round(top)} ${width} ${height}" width="${width}" height="${height}" style="max-width:100%;min-width:${Math.round(width * LEAST_SCALE)}px" role="img" aria-label="${escapeHtml(title)}. The same content follows as text."><defs><marker id="${id}-tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path class="tip" d="M0 0 8 4 0 8z"/></marker></defs>${arrows.join('')}${drawn.join('')}${words.join('')}</svg>`;
	});

	return { pictures, leastWidth: Math.round(width * LEAST_SCALE), nodes, edges };
}

/**
 * Renders a graph as a picture followed by the same content as text.
 *
 * @param {Graph} graph The graph.
 * @param {object} options
 * @param {string} options.id Prefix that keeps names unique on the page.
 * @param {string} options.title What the diagram shows, for a screen reader.
 * @param {'right' | 'down'} [options.direction] Where arrows lead. By default, right when that fits the page.
 * @returns {string} HTML.
 */
export function renderDiagram(graph, { id, title, direction }) {
	const { pictures } = draw([{ graph, id, title }], direction);

	return `<div class="diagram" tabindex="0" role="group" aria-label="${escapeHtml(title)}">${pictures[0]}</div>${renderAsText(graph)}`;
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
 * @returns {{ before: string, after: string, leastWidth: number } & Merged} Each picture as SVG, the least width of
 *     one in pixels, and what the pictures show.
 */
export function drawBeforeAndAfter(before, after, { id = '', attributesOf } = {}) {
	const {
		pictures: [older, newer],
		...rest
	} = draw(
		[
			{ graph: before, id: `${id}before`, title: 'Before the change' },
			{ graph: after, id: `${id}after`, title: 'After the change' },
		],
		'down',
		attributesOf,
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
 * Lists the boxes and arrows of a graph as text that opens on demand.
 *
 * @param {Graph} graph The graph.
 * @returns {string} HTML.
 */
export function renderAsText({ nodes, edges }) {
	const name = new Map(nodes.map(({ id, label }) => [id, label]));
	const boxes = nodes.map(
		(node) =>
			`<li><strong>${escapeHtml(node.label)}</strong> (${escapeHtml(lowerFirst(markOf(node)))})${node.detail ? `: ${inlineCode(node.detail)}` : ''}</li>`,
	);
	const arrows = edges.map(
		({ from, to, label, change }) =>
			`<li>${escapeHtml(name.get(from))} → ${escapeHtml(name.get(to))}${change ? ` (${change} by this PR)` : ''}${label ? `: ${inlineCode(label)}` : ''}</li>`,
	);

	return `<details class="as-text"><summary>Read this diagram as text</summary><ul>${boxes.join('')}${arrows.join('')}</ul></details>`;
}
