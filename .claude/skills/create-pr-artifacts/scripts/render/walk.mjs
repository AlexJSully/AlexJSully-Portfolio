// Describes each step of a walk through a comparison, and finds the arrows it goes along on each side.
import { renderVersions } from './focus.mjs';
import { escapeHtml, inlineCode } from './page.mjs';

/**
 * One step of a walk, which goes along an arrow in either direction.
 *
 * @typedef {{ title: string, from: string, to: string, before: string, after: string }} Step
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
 * @param {import('./diagram.mjs').Merged} merged The boxes and arrows.
 * @param {(edges: import('./diagram.mjs').Merged['edges']) => string} [renderMore] Renders more about the arrows that a
 *     step goes along.
 * @returns {import('./focus.mjs').Pick[]} One for each step, in order.
 */
export function explainWalk(walk, { nodes, edges }, renderMore = () => '') {
	return walk.map(({ title, from, to, before, after }, index) => {
		const ends = [from, to].map((id) => nodes.findIndex((node) => node.id === id));
		const [start, end] = ends.map((at) => (nodes[at].faces[1] ?? nodes[at].faces[0]).label);
		const lit = { before: arrowsOf(edges, 0, from, to), after: arrowsOf(edges, 1, from, to) };
		const used = new Set([...lit.before, ...lit.after].map(({ index: edge }) => edges[edge]));

		return {
			type: 'step',
			name: String(index + 1),
			title: `Step ${index + 1} of ${walk.length}: ${title}`,
			nodes: ends,
			edges: lit,
			html: `<h3><span class="muted">Step ${index + 1} of ${walk.length}</span> ${inlineCode(title)}</h3><p class="muted">${escapeHtml(start)} → ${escapeHtml(end)}</p>${renderVersions(before, after)}${renderMore([...used])}`,
		};
	});
}
