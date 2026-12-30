// Keeps the boxes of each boundary together, so that a frame around them holds no other box.
import { around, byCorner } from '../../lib/core/rectangles.mjs';
import { roomOf } from '../../lib/core/text/text-room.mjs';

/** Space between a frame and its boxes, and the height of its name above them, in pixels. */
const FRAME = 14;
const NAME = 19;

/** Where the name starts in its frame, about how wide a small letter of it is, and the room around it, in pixels. */
const NAME_LEFT = 10;
const NAME_CHAR = 7.8;
const NAME_ROOM = 4;

/** How often boxes move toward the ones they are joined to. */
const PASSES = 40;

/**
 * A place in the layout, which holds a box or lets a long arrow through.
 *
 * @typedef {object} Cell
 * @property {string} id Unique name.
 * @property {{ faces: ({ group?: string } | null)[] }} [node] The box, where it holds one.
 * @property {number} layer Its layer.
 * @property {number} order Its order in the layer.
 * @property {Cell[]} [before] Cells of the layer before that it is joined to.
 * @property {Cell[]} [after] Cells of the layer after that it is joined to.
 * @property {string} [group] The boundary it is in.
 * @property {number} [across] Its position along the layer.
 */

/** Returns the mean, or undefined for a missing or empty list. */
export function average(values) {
	return values?.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
}

/** Notes the boundary of every cell, and returns whether there is any. An arrow inside a boundary stays inside. */
function assignGroups({ cells, routes }) {
	for (const cell of cells.values()) {
		cell.group = cell.node?.faces.find((face) => face?.group)?.group;
	}

	for (const { route } of routes) {
		const [first, last] = [route[0], route.at(-1)].map((id) => cells.get(id).group);

		route.slice(1, -1).forEach((id) => (cells.get(id).group = first === last ? first : undefined));
	}

	return [...cells.values()].some(({ group }) => group);
}

/** Sorts all cells by one order of boundaries and single cells, which holds in every layer. */
function sortCells(cells) {
	const blocks = Map.groupBy(cells, ({ id, group }) => (group ? `group:${group}` : `cell:${id}`));
	const ranked = [...blocks.values()]
		.map((members) => ({ members, order: average(members.map(({ order }) => order)) }))
		.sort((a, b) => a.order - b.order);

	return ranked.flatMap(({ members }) => members.toSorted((a, b) => a.order - b.order));
}

/** Returns the first and last layer that a cell keeps other cells out of: those of its whole boundary. */
function layersOf(cell, cells) {
	const layers = cell.group
		? cells.filter(({ group }) => group === cell.group).map(({ layer }) => layer)
		: [cell.layer];

	return [Math.min(...layers), Math.max(...layers)];
}

/** Lists how far each cell has to stay from the cells sorted before it. */
function findDistances(sorted, extent, gap, isDown) {
	const spans = new Map(sorted.map((cell) => [cell, layersOf(cell, sorted)]));

	return sorted.flatMap((cell, index) =>
		sorted.slice(0, index).flatMap((earlier) => {
			const isTogether = cell.group && cell.group === earlier.group;
			const [first, last] = spans.get(cell);
			const [earlierFirst, earlierLast] = spans.get(earlier);
			const isApart = isTogether ? cell.layer !== earlier.layer : first > earlierLast || earlierFirst > last;

			if (isApart) {
				return [];
			}

			const frames = isTogether
				? 0
				: (earlier.group ? FRAME : 0) + (cell.group ? FRAME + (isDown ? 0 : NAME) : 0);

			return [{ earlier, cell, distance: (extent(earlier) + extent(cell)) / 2 + gap + frames }];
		}),
	);
}

/** Moves the cells as near to their wanted positions as the distances allow, pushing from both ends alike. */
function solve(sorted, distances, wanted) {
	const forward = new Map(wanted);
	const backward = new Map(wanted);

	// The distances are in the order of `cell`, so each position that one reads is final.
	for (const { earlier, cell, distance } of distances) {
		forward.set(cell, Math.max(forward.get(cell), forward.get(earlier) + distance));
	}

	for (const { earlier, cell, distance } of distances.toReversed()) {
		backward.set(earlier, Math.min(backward.get(earlier), backward.get(cell) - distance));
	}

	sorted.forEach((cell) => (cell.across = (forward.get(cell) + backward.get(cell)) / 2));
}

/**
 * Gives every cell its position along its layer, with the boxes of each boundary apart from all others.
 *
 * @param {{ cells: Map<string, Cell>, routes: { route: string[] }[] }} graph The cells, with their order.
 * @param {{ extent: (cell: Cell) => number, gap: number, isDown: boolean }} options The size of a cell along its
 *     layer, the space between two of them, and whether a layer is a row.
 * @returns {boolean} Whether there is a boundary. Without one, nothing is done.
 */
export function placeInBoundaries(graph, { extent, gap, isDown }) {
	if (!assignGroups(graph)) {
		return false;
	}

	const sorted = sortCells([...graph.cells.values()]);
	const distances = findDistances(sorted, extent, gap, isDown);

	solve(
		sorted,
		distances,
		sorted.map((cell) => [cell, 0]),
	);

	for (let pass = 0; pass < PASSES; pass += 1) {
		const wanted = sorted.map((cell) => {
			const joined = [...(cell.before ?? []), ...(cell.after ?? [])].map(({ across }) => across);

			return [cell, (cell.across + (average(joined) ?? cell.across)) / 2];
		});

		solve(sorted, distances, wanted);
	}

	return true;
}

/**
 * Returns the frame of each boundary.
 *
 * @param {(Cell & { x: number, y: number, width: number, height: number })[]} boxes The placed boxes.
 * @returns {Map<string, { x: number, y: number, width: number, height: number }>} The upper left corner and the size
 *     of each frame, by the `id` of its boundary.
 */
export function framesOf(boxes) {
	const groups = Map.groupBy(
		boxes.filter(({ group }) => group),
		({ group }) => group,
	);

	return new Map(
		[...groups].map(([id, members]) => {
			const { x, y, width, height } = around(members.map(byCorner));

			return [
				id,
				{ x: x - FRAME, y: y - FRAME - NAME, width: width + FRAME * 2, height: height + FRAME * 2 + NAME },
			];
		}),
	);
}

/**
 * Returns the place of the name of a boundary, which is above the boxes in its frame and never wider than it.
 *
 * @param {{ x: number, y: number, width: number }} frame The frame, by its upper left corner.
 * @param {string} label The name.
 * @returns {{ x: number, y: number, width: number, height: number }} The middle and the size of the place.
 */
export function nameAreaOf({ x, y, width: frameWidth }, label) {
	const width = Math.min(roomOf(label) * NAME_CHAR + NAME_ROOM * 2, frameWidth - NAME_LEFT * 2);

	return { x: x + NAME_LEFT - NAME_ROOM + width / 2, y: y + NAME_ROOM + NAME / 2, width, height: NAME };
}
