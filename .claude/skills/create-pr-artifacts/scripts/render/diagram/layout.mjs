// Puts the boxes of a graph in layers, orders each layer to cross few arrows, and gives every box its place.
import { average, placeInBoundaries } from './boundaries.mjs';

/** Width of a box without anything special in it, in pixels. */
const NODE_WIDTH = 178;

/** Space between two boxes of one layer, and between two layers with and without words on their arrows. */
const SIBLING_GAP = 22;
const LAYER_GAP = { right: { plain: 54, labelled: 118 }, down: { plain: 46, labelled: 74 } };

/** Width a virtual node takes, which is where a long arrow passes between boxes. */
const LANE = 26;

/** How many passes over the layers order the boxes, and how many more line them up. The direction alternates. */
const SWEEPS = 6;

/** Space that the name of a boundary adds between two rows, in pixels. */
const BOUNDARY_GAP = 20;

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

/** Lines up the cells of every layer with the ones they are joined to. */
function lineUp(layers, extent) {
	const packAll = (wantedOf, ordered = layers) => {
		ordered.forEach((layer) => pack(layer, extent, layer.map(wantedOf)));
	};

	packAll(() => 0);

	for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
		const [side, ordered] = sweep % 2 === 0 ? ['before', layers] : ['after', layers.toReversed()];

		packAll((cell) => average(cell[side]?.map(({ across }) => across)) ?? cell.across, ordered);
	}
}

/** Gives every cell its size and position. `across` is the direction in which a layer extends. */
function position(graph, { direction, labelled, sizeOf }) {
	const { layers } = graph;
	const all = layers.flat();
	const isDown = direction === 'down';

	for (const cell of all) {
		const lane = { width: isDown ? LANE : NODE_WIDTH, height: LANE };

		Object.assign(cell, cell.node ? sizeOf(cell.node) : lane);
	}

	const extent = (cell) => (isDown ? cell.width : cell.height);
	const depth = (cell) => (isDown ? cell.height : cell.width);
	const hasBoundaries = placeInBoundaries(graph, { extent, gap: SIBLING_GAP, isDown });

	if (!hasBoundaries) {
		lineUp(layers, extent);
	}

	const gap = LAYER_GAP[direction][labelled ? 'labelled' : 'plain'] + (hasBoundaries && isDown ? BOUNDARY_GAP : 0);
	let along = 0;

	for (const layer of layers) {
		const thickness = Math.max(...layer.map(depth));

		layer.forEach((cell) => {
			cell.along = along + thickness / 2;
			cell.thickness = thickness;
		});
		along += thickness + gap;
	}

	const start = Math.min(...all.map((cell) => cell.across - extent(cell) / 2));
	const end = Math.max(...all.map((cell) => cell.across + extent(cell) / 2));

	for (const cell of all) {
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

/**
 * Lays out the boxes and arrows of a graph.
 *
 * @param {{ id: string, faces: object[] }[]} nodes The boxes.
 * @param {{ from: string, to: string }[]} edges The arrows.
 * @param {object} options
 * @param {'right' | 'down'} [options.direction] Where arrows lead. By default, right for a graph of few layers.
 * @param {boolean} options.labelled Whether an arrow has words.
 * @param {(node: object) => { width: number, height: number }} options.sizeOf Returns the size of a box.
 * @returns {{ cells: Map<string, any>, routes: { edge: object, turned: boolean, route: string[] }[], size: { width: number, height: number }, direction: 'right' | 'down' }}
 *     Every cell with its middle, its size and the `thickness` of its layer, the cells that each arrow passes, the size of
 *     the whole, and the direction.
 */
export function layOut(nodes, edges, { direction, labelled, sizeOf }) {
	const links = withoutCycles(nodes, edges);
	const layerOf = assignLayers(nodes, links);
	const chosen = direction ?? (Math.max(...layerOf.values()) < 4 ? 'right' : 'down');
	const graph = buildCells(nodes, links, layerOf);

	orderLayers(graph);

	const size = position(graph, { direction: chosen, labelled, sizeOf });

	return { cells: graph.cells, routes: graph.routes, size, direction: chosen };
}
