// Renders the comparison of the parts as text: each step, what one side has and the other has not, and what stays, once.
import { listGraph } from '../diagram/diagram.mjs';
import { explainWalk } from './walk.mjs';

/** Style of the text. */
export const AS_TEXT_STYLE = `
.steps-told{display:grid;gap:14px;margin:0;padding:0;list-style:none}
.steps-told h3{font-size:15px}
.steps-told h4{margin:0 0 2px;font-size:13px;color:var(--muted)}
`;

/** Returns whether a box or an arrow is the same on another side. */
const isSameOn = (other, item) =>
	item.id === undefined
		? other.edges.some(({ from, to, label }) => from === item.from && to === item.to && label === item.label)
		: item.kind === 'context' && other.nodes.some(({ id }) => id === item.id);

/**
 * Lists the boxes and arrows of both sides of a comparison beside each other.
 *
 * @param {{ before: import('../diagram/diagram.mjs').Graph, after: import('../diagram/diagram.mjs').Graph }} sides Both sides.
 * @param {(item: object, other: import('../diagram/diagram.mjs').Graph) => boolean} [isShown] Whether an item of one side is
 *     in the list, from the item and the other side. By default, all are.
 * @returns {string} HTML.
 */
export function renderSidesAsText({ before, after }, isShown = () => true) {
	const part = (name, version, other) => {
		const list = listGraph([before, after], version, (item) => isShown(item, other));

		return `<div class="as-text"><h3>${name}</h3>${list || '<p>Nothing that is not on the other side as well.</p>'}</div>`;
	};

	return `<div class="sides">${part('Before', 0, after)}${part('After', 1, before)}</div>`;
}

/**
 * Renders the comparison of the parts as text.
 *
 * @param {{ before: import('../diagram/diagram.mjs').Graph, after: import('../diagram/diagram.mjs').Graph }} sides Both sides,
 *     with their marks.
 * @param {import('./walk.mjs').Step[]} walk The steps.
 * @param {import('../diagram/diagram.mjs').Merged} merged The boxes and arrows of both.
 * @returns {string} HTML.
 */
export function renderPartsAsText({ before, after }, walk, merged) {
	const steps = explainWalk(walk, merged).map(({ html }) => `<li>${html}</li>`);
	const same = listGraph([before, after], 1, (item) => isSameOn(before, item));

	return `<ol class="steps-told">${steps.join('')}</ol>${renderSidesAsText({ before, after }, (item, other) => !isSameOn(other, item))}${same ? `<div class="as-text"><h3>The same before and after</h3>${same}</div>` : ''}`;
}
