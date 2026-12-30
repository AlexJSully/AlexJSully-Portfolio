// Describes each part of a comparison: what changes there and why, what it connects to, and where its code is.
import { SHAPES } from '../../lib/pull-request/shapes.mjs';
import { renderChip } from '../colours/chip.mjs';
import { markOf } from '../diagram/box.mjs';
import { labelOf, shownFace } from '../diagram/diagram.mjs';
import { pickOnClick, renderVersions } from '../diagram/focus.mjs';
import { LEAST_TOUCH, escapeHtml, fileUrl, inlineCode } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';

/** Says what an arrow's change means, with a sign so that the colour is never alone. */
const CHANGES = { added: ['+', 'added'], removed: ['−', 'removed'] };

/** Renders how the pull request affects a box as a tag. */
const renderMark = (face) => renderChip(face.kind === 'context' ? 'fact' : face.kind, inlineCode(markOf(face)));

/** Style of the list of a part's arrows. */
export const EXPLORE_STYLE = `
.connections{margin:0;padding:0;list-style:none;font-size:13px}
.connections .added,.connections .removed{font-weight:600}
.changes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px 24px;margin:0;padding:0;list-style:none}
.changes li{display:grid;gap:3px;align-content:start;justify-items:start}
.changes button{min-height:24px;padding:0;border:0;background:none;font:inherit;font-weight:650;color:var(--accent);text-align:left;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
@media (pointer:coarse){.changes button{min-height:${LEAST_TOUCH}px}}
`;

/** Names a part, with both names when the change replaces one by another. */
function nameOf(node) {
	const [before, after] = node.faces;

	return before && after && before.label !== after.label ? `${before.label} → ${after.label}` : shownFace(node).label;
}

/**
 * Lists the parts that the change adds, alters or removes, with the reason for each, for a reader who has picked nothing.
 *
 * @param {string} view Name of the comparison.
 * @param {import('../diagram/diagram.mjs').Merged} merged The boxes.
 * @param {number} offset Position of the first part among the picks of the comparison.
 * @returns {string} HTML, which is empty when no part changes.
 */
export function renderChanges(view, { nodes }, offset) {
	const items = nodes.flatMap((node, index) => {
		const [before, after] = node.faces;
		const shown = shownFace(node);

		if (shown.kind === 'context') {
			return [];
		}

		const why = after?.why || before?.why;

		return `<li><span class="row"><button type="button"${pickOnClick(view, offset + index)}>${inlineCode(nameOf(node))}</button>${renderMark(shown)}</span>${why ? `<p>${inlineCode(why)}</p>` : ''}</li>`;
	});

	return items.length > 0 ? `<h3>What changes</h3><ul class="changes">${items.join('')}</ul>` : '';
}

/** Lists the arrows of a part, with what the change does to each. */
function renderConnections({ id }, nodes, edges) {
	const items = edges
		.filter(({ from, to }) => from === id || to === id)
		.map((edge) => {
			const { from, to } = edge;
			const { change, label } = shownFace(edge);
			const [sign, word] = CHANGES[change] ?? [];
			const where = from === id ? `to ${labelOf(nodes, to)}` : `from ${labelOf(nodes, from)}`;

			return `<li>${sign ? `<span class="${change}">${sign} ${word}</span> ` : ''}${inlineCode(where)}${label ? `: ${inlineCode(label)}` : ''}</li>`;
		});

	return items.length > 0 ? `<div><h4>Arrows</h4><ul class="connections">${items.join('')}</ul></div>` : '';
}

/** Links the code of a part on both commits. */
function renderCode(pr, [before, after]) {
	const link =
		(sha, note) =>
		({ path, lines }) => {
			const where = lines ? `${path}:${lines[0]}-${lines[1]}` : path;

			return `${renderLink(pr, fileUrl(pr.repo, sha, path, lines), `<code translate="no">${escapeHtml(where)}</code>`)}${note}`;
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
 * @param {import('../page/page.mjs').PullRequest} pr The pull request.
 * @param {import('../diagram/diagram.mjs').Merged} merged The boxes, which may say `why` and name their `files`, and the arrows.
 * @param {(id: string) => string} [renderData] Renders the data at a box.
 * @returns {import('../diagram/focus.mjs').Pick[]} One for each box, in order.
 */
export function explainParts(pr, { nodes, edges }, renderData = () => '') {
	return nodes.map((node, index) => {
		const [before, after] = node.faces;
		const name = nameOf(node);
		const shown = shownFace(node);
		const joined = edges.flatMap((edge, position) =>
			edge.from === node.id || edge.to === node.id ? [{ edge, position }] : [],
		);
		const others = joined.map(({ edge }) =>
			nodes.findIndex(({ id }) => id === (edge.from === node.id ? edge.to : edge.from)),
		);
		const why = after?.why || before?.why;
		const says = (face) => (face ? face.detail || face.label : 'Not there.');
		const lit = joined.map(({ position }) => ({ index: position }));
		const parts = [
			`<h3>${inlineCode(name)} ${renderMark(shown)}</h3><p class="muted">${escapeHtml(SHAPES[shown.shape].name)}</p>`,
			why ? `<p>${inlineCode(why)}</p>` : '',
			renderData(node.id),
			renderVersions(says(before), says(after)),
			renderConnections(node, nodes, edges),
			renderCode(pr, node.faces),
		];

		return {
			type: 'part',
			name,
			nodes: [index, ...new Set(others)],
			picked: [index],
			edges: { before: lit, after: lit },
			html: parts.join(''),
		};
	});
}
