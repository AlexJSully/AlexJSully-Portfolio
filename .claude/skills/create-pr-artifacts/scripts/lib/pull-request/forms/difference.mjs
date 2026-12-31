// Checks that the two sides of an architecture comparison differ, so that no page shows one picture twice.
import { plain } from './change.mjs';
import { listOf } from './checker.mjs';

/** Returns a text of a part as it is compared, which is empty where the part has none. */
const wordsOf = (text) => plain(text ?? '');

/** Returns the arrows of a part on one side, as text to compare. */
const arrowsOf = (graph, id) =>
	listOf(graph?.edges)
		.filter((edge) => edge?.from === id || edge?.to === id)
		.map(({ from, to, label }) => JSON.stringify([from, to, wordsOf(label)]))
		.sort()
		.join();

/** Says what is wrong with the kinds of a part that both sides have, or returns nothing. */
function describeKinds(before, after) {
	if (before === 'removed' && after === 'new') {
		return undefined;
	}

	if (before !== after) {
		return `is ${after}, and ${before} in \`before\`: a part on both sides has one kind, or is \`removed\` before and \`new\` after where another part takes its place`;
	}

	return ['new', 'removed'].includes(after)
		? `is ${after}, and the part is on both sides: write \`changed\` or \`affected\``
		: undefined;
}

/** Says what is wrong with a part of one kind that both sides have, or returns nothing. */
function describePart(kind, before, after, hasOtherArrows) {
	const isOther = (field) => wordsOf(before[field]) !== wordsOf(after[field]);
	const looksOther = ['label', 'detail', 'shape'].some(isOther);

	if (kind === 'changed' && !looksOther && !hasOtherArrows) {
		return 'is changed, and its label, detail, shape and arrows are the same on both sides: say in `detail` what the part does on each commit';
	}

	if (kind === 'affected' && !isOther('detail')) {
		return 'is affected, and its `detail` is the same on both sides: say there what comes out of the part on each commit';
	}

	if (kind === 'context' && looksOther) {
		return 'is context, and differs from the part in `before`: write `changed` where its code changes, or `affected` where its code stays and another result comes out';
	}

	return undefined;
}

/**
 * Checks that the diagrams of both sides differ, and that each part differs where its kind says so.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ before?: object, after?: object }} data Both sides.
 * @param {string} path Their path in the data.
 */
export function checkDifference(check, { before, after }, path) {
	const [older, newer] = [before, after].map((graph) => listOf(graph?.nodes).filter((node) => node?.id));
	const sides = [
		{ name: 'before', nodes: older, others: newer, only: 'removed' },
		{ name: 'after', nodes: newer, others: older, only: 'new' },
	];
	let differs = false;

	for (const { name, nodes, others, only } of sides) {
		nodes.forEach((node, index) => {
			const at = `${path}.${name}.nodes[${index}]`;
			const other = others.find(({ id }) => id === node.id);

			if (!other) {
				differs = true;

				if (![only, 'context'].includes(node.kind)) {
					check.add(`${at}.kind`, `is ${node.kind}, and the part is only in \`${name}\`: write \`${only}\``);
				}
			} else if (name === 'after') {
				const kinds = describeKinds(other.kind, node.kind);
				const hasOtherArrows = arrowsOf(before, node.id) !== arrowsOf(after, node.id);
				const problem = kinds ?? describePart(node.kind, other, node, hasOtherArrows);

				differs ||= hasOtherArrows || node.kind !== 'context';

				if (problem) {
					check.add(kinds ? `${at}.kind` : at, problem);
				}
			}
		});
	}

	if (!differs && newer.length > 0) {
		check.add(
			`${path}.after`,
			'draws the same picture as `before`: show the part whose rule or result differs as `changed` or `affected`, or leave the artifact out',
		);
	}
}

/**
 * Checks that something happens differently in at least one step of a walk.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ before?: string, after?: string }[] | undefined} walk The steps.
 * @param {string} path Their path in the data.
 */
export function checkStepsDiffer(check, walk, path) {
	const steps = listOf(walk);

	if (steps.length > 0 && steps.every((step) => wordsOf(step?.before) === wordsOf(step?.after))) {
		check.add(path, 'says the same before and after in every step: name what happens differently where it does');
	}
}
