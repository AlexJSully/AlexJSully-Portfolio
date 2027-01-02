// The boxes and arrows that a code tour and an architecture page share, and their checks.
import { SHAPES } from '../shapes.mjs';
import { listOf } from './checker.mjs';

/** The most boxes in one diagram. */
const MAX_NODES = 12;

/** The most boundaries in one diagram, and the most characters in the name of one, which has to fit above one box. */
const MAX_GROUPS = 4;
const MAX_GROUP_LABEL = 28;

/** How a pull request can affect a box. */
export const KINDS = ['new', 'changed', 'context', 'removed'];

/** Boxes and arrows of a blank form. */
export const EXAMPLE_GRAPH = {
	nodes: [
		{ id: 'form', label: '', detail: '', shape: 'screen', kind: 'changed' },
		{ id: 'api', label: '', detail: '', shape: 'server', kind: 'context' },
	],
	edges: [{ from: 'form', to: 'api', label: '' }],
};

/** What a diagram may hold. Printed for every form that has one. */
export const GRAPH_RULE = `Diagrams: up to ${MAX_NODES} boxes, with 48 characters in a label, 90 in a detail and 32 on an arrow. \`kind\` is ${KINDS.join(', ')}. \`shape\` says what the code behind the box is, and process only when nothing else fits: ${Object.entries(
	SHAPES,
)
	.map(([shape, { use }]) => `${shape}, ${use}`)
	.join(
		'; ',
	)}. To frame what belongs together, such as a package, a process or a network, add \`"groups": [{"id": "", "label": ""}]\` beside \`nodes\`, up to ${MAX_GROUPS} with ${MAX_GROUP_LABEL} characters in a label, and the \`group\` of each box in it.`;

/** Checks the boundaries of a diagram, and that each box names one of them or none. */
function checkGroups(check, graph, path) {
	const { groups: listed = [] } = graph ?? {};
	const groups = check.list(listed, `${path}.groups`, 0, MAX_GROUPS);
	const used = listOf(graph?.nodes).map((node) => node?.group);
	const ids = groups.map(({ id }) => id);

	groups.forEach((group, index) => {
		const at = `${path}.groups[${index}]`;

		check.keys(group, at, ['id', 'label']);
		check.prose(group.label, `${at}.label`, MAX_GROUP_LABEL);

		if (check.text(group.id, `${at}.id`, 40) && ids.indexOf(group.id) !== index) {
			check.add(`${at}.id`, `"${group.id}" is used twice`);
		} else if (group.id && !used.includes(group.id)) {
			check.add(at, 'holds no box');
		}
	});
	used.forEach((group, index) => {
		if (group !== undefined && !ids.includes(group)) {
			check.add(`${path}.nodes[${index}].group`, `"${group}" is not the id of a group`);
		}
	});
}

/**
 * Checks a diagram's boxes and arrows.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ nodes: object[], edges: object[], groups?: object[] } | undefined} graph The diagram.
 * @param {string} path Its path in the data.
 * @param {{ node?: string[], edge?: string[], kinds?: string[] | null, shapes?: string[] }} [more] Fields of a box and of an arrow
 *     beside the usual ones, the kinds that a box can have, or null where it has none, and the shapes that it can have.
 */
export function checkGraph(
	check,
	graph,
	path,
	{ node: nodeFields = [], edge: edgeFields = [], kinds = KINDS, shapes = Object.keys(SHAPES) } = {},
) {
	const ids = new Set();
	const fields = ['id', 'label', 'detail', 'shape', ...(kinds ? ['kind'] : []), 'group', ...nodeFields];

	check.list(graph?.nodes, `${path}.nodes`, 1, MAX_NODES).forEach((node, index) => {
		const at = `${path}.nodes[${index}]`;

		check.keys(node, at, fields);
		check.prose(node.label, `${at}.label`, 48);

		if (node.detail) {
			check.prose(node.detail, `${at}.detail`, 90);
		}

		if (check.text(node.id, `${at}.id`, 40) && ids.has(node.id)) {
			check.add(`${at}.id`, `"${node.id}" is used twice`);
		}

		if (!shapes.includes(node.shape)) {
			check.add(`${at}.shape`, `must be one of ${shapes.join(', ')}`);
		}

		if (kinds && !kinds.includes(node.kind)) {
			check.add(`${at}.kind`, `must be one of ${kinds.join(', ')}`);
		}

		ids.add(node.id);
	});
	checkGroups(check, graph, path);
	check.list(graph?.edges, `${path}.edges`, 0, MAX_NODES * 2).forEach((edge, index) => {
		const at = `${path}.edges[${index}]`;

		check.keys(edge, at, ['from', 'to', 'label', ...edgeFields]);

		for (const end of ['from', 'to']) {
			if (!ids.has(edge[end])) {
				check.add(`${at}.${end}`, `"${edge[end]}" is not the id of a node`);
			}
		}

		if (edge.from === edge.to) {
			check.add(at, 'joins a node to itself');
		}

		if (edge.label) {
			check.prose(edge.label, `${at}.label`, 32);
		}
	});
}
