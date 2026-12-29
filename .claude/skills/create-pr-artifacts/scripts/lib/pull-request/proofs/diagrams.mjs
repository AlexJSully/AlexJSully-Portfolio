// Writes the diagrams of the data, and the tables of its records, as text, so that an auditor can compare each box, arrow
// and field with the code.
import { listOf } from '../forms/checker.mjs';
import { SHAPES } from '../shapes.mjs';
import { numberedLines } from './locate.mjs';

/** The most lines of code that are shown for one box. */
const MAX_LINES = 14;

/** Lists the diagrams of the data, each with the commit it is about. The drawing of a term is about none. */
function diagramsOf(data) {
	const { architecture = {}, 'code-tour': tour = {}, terms } = data;

	return [
		{ path: 'architecture.before', side: 'base', graph: architecture.before },
		{ path: 'architecture.after', side: 'head', graph: architecture.after },
		{ path: 'architecture.data.before', side: 'base', graph: architecture.data?.before },
		{ path: 'architecture.data.after', side: 'head', graph: architecture.data?.after },
		{ path: 'code-tour.flow', side: 'head', graph: tour.flow },
		...listOf(terms).map(({ diagram }, index) => ({ path: `terms[${index}].diagram`, graph: diagram })),
	].filter(({ graph }) => listOf(graph?.nodes).length > 0);
}

/** Says all that one box holds. */
function describeBox({ label, shape, kind, detail, group, sample }, groups) {
	const frame = listOf(groups).find(({ id }) => id === group);
	const about = [
		SHAPES[shape]?.name.toLowerCase() ?? shape,
		...(kind ? [kind] : []),
		...(frame ? [`in "${frame.label}"`] : []),
	];
	const rows = listOf(sample).map((row) => `    ${row}`);

	return [`- ${label} (${about.join(', ')})${detail ? `: ${detail}` : ''}`, ...rows].join('\n');
}

/** Says what a diagram shows. */
function describe({ title, nodes, edges, groups }, side) {
	const labels = new Map(nodes.map(({ id, label }) => [id, label]));
	const arrows = listOf(edges).map(
		({ from, to, label }) => `- ${labels.get(from)} -> ${labels.get(to)}${label ? `: ${label}` : ''}`,
	);
	const hasSamples = nodes.some(({ sample }) => listOf(sample).length > 0);

	const about = side
		? `A diagram of the code ${side === 'base' ? 'before' : 'after'} the change.`
		: `A drawing of the idea, "${title}".`;
	const samples = side
		? 'made-up data that has to be what the code makes of the data in the box before'
		: 'made-up data';

	return [
		about,
		`Boxes${hasSamples ? `, with ${samples}` : ''}:`,
		...nodes.map((node) => describeBox(node, groups)),
		...(arrows.length > 0 ? ['Arrows:', ...arrows] : ['No arrows.']),
	].join('\n');
}

/** Says which fields a record has on one side. */
const describeFields = (when, record) =>
	record
		? [
				`${when}:`,
				...listOf(record.fields).map(
					({ name, type, was }) => `- ${name}: ${type}${was ? `, which was ${was}` : ''}`,
				),
			]
		: [`${when}: not there.`];

/** What an auditor compares the drawing of a term with. */
const IDEA = {
	name: 'A drawing of the idea',
	text: 'Compare each box, arrow and step with the definition and its source.',
};

/** What an auditor is told where the data names no code. */
const NO_CODE = { name: 'No code', text: 'Nothing here names its code. Open the code and look for each part.' };

/** Returns what the tables of the records state. */
const proveRecords = ({ architecture = {} }) =>
	listOf(architecture.data?.records).map(({ name, before, after }, index) => ({
		path: `architecture.data.records[${index}]`,
		text: [
			`The fields of ${name}.`,
			...describeFields('Before the change', before),
			...describeFields('After it', after),
		].join('\n'),
		isCompound: true,
		evidence: [NO_CODE],
	}));

/**
 * Returns what each diagram and each table of fields states, with the code that the boxes name.
 *
 * @param {Record<string, any>} data The data, without a mistake in its form.
 * @param {import('../../project/commits.mjs').Commits} commits The two commits.
 * @returns {Promise<import('./proofs.mjs').Entry[]>} One entry for each diagram, then one for each record.
 */
export async function proveDiagrams(data, commits) {
	const diagrams = await Promise.all(
		diagramsOf(data).map(async ({ path, side, graph }) => {
			const places = graph.nodes.flatMap(({ label, files }) =>
				listOf(files).map(({ path: file, lines }) => ({ label, file, lines })),
			);
			const evidence = await Promise.all(
				places.map(async ({ label, file, lines }) => {
					const content = await commits.getFile(side, file);
					const [first, last] = lines ?? [1, MAX_LINES];

					return {
						name: `${label}: ${file}`,
						text: numberedLines(content, [first, Math.min(last, first + MAX_LINES - 1)], 0),
					};
				}),
			);

			return {
				path,
				text: describe(graph, side),
				isCompound: true,
				evidence: evidence.length > 0 ? evidence : [side ? NO_CODE : IDEA],
			};
		}),
	);

	return [...diagrams, ...proveRecords(data)];
}
