// The boxes and arrows that a code tour and an architecture page share, and their checks.

/** The most boxes in one diagram. */
export const MAX_NODES = 12;

const KINDS = ['new', 'changed', 'context', 'removed'];

/** Boxes and arrows of a blank form. */
export const EXAMPLE_GRAPH = {
	nodes: [
		{ id: 'form', label: '', detail: '', kind: 'changed' },
		{ id: 'api', label: '', detail: '', kind: 'context' },
	],
	edges: [{ from: 'form', to: 'api', label: '' }],
};

/** What a diagram may hold. Printed for every form that has one. */
export const GRAPH_RULE = `Diagrams: up to ${MAX_NODES} boxes, with 48 characters in a label, 90 in a detail and 32 on an arrow. \`kind\` is ${KINDS.join(', ')}.`;

/**
 * Checks a diagram's boxes and arrows.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ nodes: object[], edges: object[] } | undefined} graph The diagram.
 * @param {string} path Its path in the data.
 * @param {{ node?: string[], edge?: string[] }} [more] Fields of a box and of an arrow beside the usual ones.
 */
export function checkGraph(check, graph, path, { node: nodeFields = [], edge: edgeFields = [] } = {}) {
	const ids = new Set();

	check.list(graph?.nodes, `${path}.nodes`, 1, MAX_NODES).forEach((node, index) => {
		const at = `${path}.nodes[${index}]`;

		check.keys(node, at, ['id', 'label', 'detail', 'kind', ...nodeFields]);
		check.text(node.label, `${at}.label`, 48);

		if (node.detail) {
			check.text(node.detail, `${at}.detail`, 90);
		}

		if (check.text(node.id, `${at}.id`, 40) && ids.has(node.id)) {
			check.add(`${at}.id`, `"${node.id}" is used twice`);
		}

		if (!KINDS.includes(node.kind)) {
			check.add(`${at}.kind`, `must be one of ${KINDS.join(', ')}`);
		}

		ids.add(node.id);
	});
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
			check.text(edge.label, `${at}.label`, 32);
		}
	});
}
