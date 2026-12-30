// Describes each step of a walk through a comparison, and finds the arrows it goes along on each side.
import { labelOf } from '../diagram/diagram.mjs';
import { renderVersions } from '../diagram/focus.mjs';
import { escapeHtml, inlineCode } from '../text/html.mjs';

/**
 * One step of a walk, which goes along an arrow in either direction.
 *
 * @typedef {{ title: string, from: string, to: string, before: string, after: string, dataStep?: number | null }} Step
 *     `dataStep` is the number of the step of the data that belongs to it, where there is one.
 */

/** Returns the arrows of one side that a step goes along, or the ones it goes against when there are none. */
function arrowsOf(edges, version, from, to) {
	const between = (start, end) =>
		edges.flatMap((edge, index) => (edge.faces[version] && edge.from === start && edge.to === end ? [index] : []));
	const along = between(from, to);

	return along.length > 0
		? along.map((index) => ({ index }))
		: between(to, from).map((index) => ({ index, reversed: true }));
}

/**
 * Returns a pick for each step of a walk.
 *
 * @param {Step[]} walk The steps.
 * @param {import('../diagram/diagram.mjs').Merged} merged The boxes and arrows.
 * @param {(step: Step, edges: import('../diagram/diagram.mjs').Merged['edges'], nodes: import('../diagram/diagram.mjs').Merged['nodes']) => string} [renderMore]
 *     Renders more about a step, from the arrows it goes along and all boxes.
 * @returns {import('../diagram/focus.mjs').Pick[]} One for each step, in order.
 */
export function explainWalk(walk, { nodes, edges }, renderMore = () => '') {
	return walk.map((step, index) => {
		const { title, from, to, before, after, dataStep } = step;
		const ends = [from, to].map((id) => nodes.findIndex((node) => node.id === id));
		const lit = { before: arrowsOf(edges, 0, from, to), after: arrowsOf(edges, 1, from, to) };
		const used = new Set([...lit.before, ...lit.after].map(({ index: edge }) => edges[edge]));

		return {
			type: 'step',
			name: `${index + 1}. ${title}`,
			nodes: ends,
			edges: lit,
			follows: dataStep ? dataStep - 1 : undefined,
			html: `<h3><span class="muted">Step ${index + 1} of ${walk.length}</span> ${inlineCode(title)}</h3><p class="muted">${escapeHtml(labelOf(nodes, from))} → ${escapeHtml(labelOf(nodes, to))}</p>${renderVersions(before, after)}${renderMore(step, [...used], nodes)}`,
		};
	});
}
