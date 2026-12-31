// Describes each part of a comparison: what changes there and why, what it connects to, and where its code is.
import { SHAPES } from '../../lib/pull-request/shapes.mjs';
import { renderChip } from '../colours/chip.mjs';
import { markOf } from '../diagram/box.mjs';
import { labelOf, shownFace } from '../diagram/diagram.mjs';
import { jumpTo, renderVersions } from '../diagram/focus.mjs';
import { LEAST_TOUCH, escapeHtml, fileUrl, inlineCode } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';

/** Says what an arrow's change means, with a sign so that the colour is never alone. */
const CHANGES = { added: ['+', 'added'], removed: ['−', 'removed'] };

/** The group and the sign of the tag of each kind whose name is not the group. */
const TAGS = { context: ['fact'], affected: ['changed', '≈'] };

/** Renders how the pull request affects a box as a tag. */
function renderMark(face) {
	const [group, sign] = TAGS[face.kind] ?? [face.kind];

	return renderChip(group, inlineCode(markOf(face)), sign);
}

/** Style of the list of a part's arrows, and of the list of what differs. */
export const EXPLORE_STYLE = `
.connections{margin:0;padding:0;list-style:none;font-size:13px}
.connections .added,.connections .removed{font-weight:600}
.differences{display:grid;gap:14px;margin:0;padding:0;list-style:none}
.differences>li{display:grid;gap:6px}
.differences>li+li{padding-top:14px;border-top:1px solid var(--line)}
.differences h3{font-size:15px}
.differences h4{margin:0 0 2px;font-size:13px;color:var(--muted)}
.differences button{min-height:24px;padding:0;border:0;background:none;font:inherit;font-weight:650;color:var(--accent);text-align:left;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
@media (pointer:coarse){.differences button{min-height:${LEAST_TOUCH}px}}
`;

/** Names a part, with both names when the change replaces one by another. */
function nameOf(node) {
	const [before, after] = node.faces;

	return before && after && before.label !== after.label ? `${before.label} → ${after.label}` : shownFace(node).label;
}

/** Says what an arrow of a part is on one side. */
function sayArrow({ id }, { from, to, faces }, nodes, version) {
	const where = from === id ? `to ${labelOf(nodes, to)}` : `from ${labelOf(nodes, from)}`;
	const face = faces[version];

	return face ? `Arrow ${where}${face.label ? `: ${face.label}` : ''}` : `No arrow ${where}`;
}

/**
 * Says what a part is before and after the change. Where the same is said of it on both sides, that is the first of its
 * name, its shape and its arrows that differs.
 */
function sayVersions(node, { nodes, edges }) {
	const joined = edges.filter(
		({ from, to, faces: [older, newer] }) =>
			(from === node.id || to === node.id) && !(older && newer && older.label === newer.label),
	);
	const ways = [
		(face) => (face ? face.detail || face.label : 'Not there.'),
		(face) => face?.label,
		(face) => SHAPES[face?.shape]?.name,
		(_face, version) => joined.map((edge) => sayArrow(node, edge, nodes, version)).join('. '),
	];
	const said = ways.map((say) => node.faces.map(say));

	return said.find(([before, after]) => before !== after) ?? said[0];
}

/**
 * Lists what differs: each part that the change adds, alters, affects or removes, with what it is before and after and why,
 * and what comes out in the end.
 *
 * @param {string} view Name of the comparison.
 * @param {import('../diagram/diagram.mjs').Merged} merged The boxes and the arrows.
 * @param {{ offset: number, result?: { before: string, after: string } }} options Position of the first part among the picks
 *     of the comparison, and what comes out on each side.
 * @returns {string} HTML, which is empty when nothing differs.
 */
export function renderDifferences(view, merged, { offset, result }) {
	const items = merged.nodes.flatMap((node, index) => {
		const [before, after] = node.faces;
		const shown = shownFace(node);

		if (shown.kind === 'context') {
			return [];
		}

		const why = after?.why || before?.why;

		return `<li><h3 class="row"><button type="button"${jumpTo(view, offset + index)}>${inlineCode(nameOf(node))}</button>${renderMark(shown)}</h3>${renderVersions(...sayVersions(node, merged))}${why ? `<p><strong>Why:</strong> ${inlineCode(why)}</p>` : ''}</li>`;
	});
	const end = result
		? `<li><h3>What comes out in the end</h3>${renderVersions(result.before, result.after)}</li>`
		: '';

	return items.length > 0 || end ? `<ul class="differences">${items.join('')}${end}</ul>` : '';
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
export function explainParts(pr, merged, renderData = () => '') {
	const { nodes, edges } = merged;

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
		const lit = joined.map(({ position }) => ({ index: position }));
		const parts = [
			`<h3>${inlineCode(name)} ${renderMark(shown)}</h3><p class="muted">${escapeHtml(SHAPES[shown.shape].name)}</p>`,
			why ? `<p>${inlineCode(why)}</p>` : '',
			renderData(node.id),
			renderVersions(...sayVersions(node, merged)),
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
