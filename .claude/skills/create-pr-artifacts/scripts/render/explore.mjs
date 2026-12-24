// Describes each part of a comparison: what changes there and why, what it connects to, and where its code is.
import { KIND_NAMES } from './diagram.mjs';
import { renderVersions } from './focus.mjs';
import { escapeHtml, fileUrl, inlineCode } from './page.mjs';

/** Says what an arrow's change means, with a sign so that the colour is never alone. */
const CHANGES = { added: ['+', 'added'], removed: ['−', 'removed'] };

const CHIPS = { new: 'chip--green', changed: 'chip--blue', removed: 'chip--red', context: '' };

export const EXPLORE_STYLE = `
.connections{margin:0;padding:0;list-style:none;font-size:13px}
.connections .added,.connections .removed{font-weight:600}
`;

/** Names a part, with both names when the change replaces one by another. */
function nameOf([before, after]) {
	return before && after && before.label !== after.label
		? `${before.label} → ${after.label}`
		: (after ?? before).label;
}

/** Lists the arrows of a part, with what the change does to each. */
function renderConnections({ id }, nodes, edges) {
	const labelOf = (other) => {
		const [before, after] = nodes.find((node) => node.id === other).faces;

		return (after ?? before).label;
	};
	const items = edges
		.filter(({ from, to }) => from === id || to === id)
		.map(({ from, to, faces: [before, after] }) => {
			const { change, label } = after ?? before;
			const [sign, word] = CHANGES[change] ?? [];
			const where = from === id ? `to ${labelOf(to)}` : `from ${labelOf(from)}`;

			return `<li>${sign ? `<span class="${change}">${sign} ${word}</span> ` : ''}${escapeHtml(where)}${label ? `: ${inlineCode(label)}` : ''}</li>`;
		});

	return items.length > 0 ? `<div><h4>Arrows</h4><ul class="connections">${items.join('')}</ul></div>` : '';
}

/** Links the code of a part on both commits. */
function renderCode(pr, [before, after]) {
	const link =
		(sha, note) =>
		({ path, lines }) => {
			const where = lines ? `${path}:${lines[0]}-${lines[1]}` : path;

			return `<a href="${fileUrl(pr.repo, sha, path, lines)}"><code>${escapeHtml(where)}</code></a>${note}`;
		};
	const links = [
		...(after?.files ?? []).map(link(pr.headSha, '')),
		...(before?.files ?? []).map(link(pr.baseSha, ' (before)')),
	];

	return links.length > 0 ? `<p>Code: ${links.join(', ')}</p>` : '';
}

/**
 * Returns a pick for each part of a comparison.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {import('./diagram.mjs').Merged} merged The boxes, which may say `why` and name their `files`, and the arrows.
 * @returns {import('./focus.mjs').Pick[]} One for each box, in order.
 */
export function explainParts(pr, { nodes, edges }) {
	return nodes.map((node, index) => {
		const [before, after] = node.faces;
		const shown = after ?? before;
		const joined = edges.flatMap((edge, position) =>
			edge.from === node.id || edge.to === node.id ? [{ edge, position }] : [],
		);
		const others = joined.map(({ edge }) =>
			nodes.findIndex(({ id }) => id === (edge.from === node.id ? edge.to : edge.from)),
		);
		const why = after?.why || before?.why;
		const says = (face) => (face ? face.detail || face.label : 'Not there.');
		const lit = joined.map(({ position }) => ({ index: position }));
		const mark = shown.mark ?? KIND_NAMES[shown.kind];
		const parts = [
			`<h3>${escapeHtml(nameOf(node.faces))} <span class="chip ${CHIPS[shown.kind]}">${escapeHtml(mark)}</span></h3>`,
			why ? `<p>${inlineCode(why)}</p>` : '',
			renderVersions(says(before), says(after)),
			renderConnections(node, nodes, edges),
			renderCode(pr, node.faces),
		];

		return {
			type: 'part',
			name: nameOf(node.faces),
			nodes: [index, ...new Set(others)],
			picked: [index],
			edges: { before: lit, after: lit },
			html: parts.join(''),
		};
	});
}
