// Writes the diagrams of the data, and the tables of its records, as text, so that an auditor can compare each box, arrow
// and field with the code.
import { COMMIT_OF, commandOn, listOf } from '../forms/checker.mjs';
import { stagesOf } from '../forms/recorded.mjs';
import { SHAPES } from '../shapes.mjs';
import { cut, numberedLines } from './locate.mjs';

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
function describeBox({ label, shape, kind, detail, group }, groups) {
	const frame = listOf(groups).find(({ id }) => id === group);
	const about = [
		SHAPES[shape]?.name.toLowerCase() ?? shape,
		...(kind ? [kind] : []),
		...(frame ? [`in "${frame.label}"`] : []),
	];

	return `- ${label} (${about.join(', ')})${detail ? `: ${detail}` : ''}`;
}

/** Says what a diagram shows. */
function describe({ title, nodes, edges, groups }, side) {
	const labels = new Map(nodes.map(({ id, label }) => [id, label]));
	const arrows = listOf(edges).map(
		({ from, to, label }) => `- ${labels.get(from)} -> ${labels.get(to)}${label ? `: ${label}` : ''}`,
	);
	const about = side
		? `A diagram of the code ${side === 'base' ? 'before' : 'after'} the change.`
		: `A drawing of the idea, "${title}".`;

	return [
		about,
		'Boxes:',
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

/** Returns lines of a commit as evidence. */
async function readLines(commits, side, name, { file, lines }) {
	const content = await commits.getFile(side, file);

	return {
		name: `${name}: ${file}`,
		text: cut(numberedLines(content, lines ?? [1, content.split('\n').length], 0), MAX_LINES),
	};
}

/** Returns what the tables of the records state, with the code that defines each. */
const proveRecords = ({ architecture = {} }, commits) =>
	Promise.all(
		listOf(architecture.data?.records).map(async ({ name, before, after }, index) => ({
			path: `architecture.data.records[${index}]`,
			text: [
				`The fields of ${name}.`,
				...describeFields('Before the change', before),
				...describeFields('After it', after),
			].join('\n'),
			isCompound: true,
			evidence: await Promise.all([
				...(before ? [readLines(commits, 'base', 'Before the change', before)] : []),
				...(after ? [readLines(commits, 'head', 'After it', after)] : []),
			]),
		})),
	);

/** Returns what the stages state: what the code does to the data at each box. */
function proveStages({ architecture = {} }, commits) {
	const { data } = architecture;

	return Promise.all(
		(data?.recorded ? stagesOf(data) : []).map(async ({ role, label, note, only, ...place }, index) => ({
			path: `architecture.data.recorded.stages[${index}]`,
			text: `The code at this place ${role === 'source' ? `takes in "${label}"` : `is the ${role} from which "${label}" comes`}${note ? `: ${note}` : ''}.`,
			evidence: [await readLines(commits, only ?? 'head', label, place)],
		})),
	);
}

/** Returns what the page says of the program that sends the records, which could otherwise make up a result. */
function proveProgram({ architecture = {} }) {
	const { recorded } = architecture.data ?? {};

	return recorded
		? [
				{
					path: 'architecture.data.recorded.command',
					text: `The program calls the project's own functions with the records of its files. Which record gets through, and why one is refused, comes from what these functions return. The program may add \`${recorded.key}\` to name a record, and may choose what it passes to these functions. It alters nothing else in what it prints.`,
					evidence: [
						{
							name: 'The command',
							text: ['before', 'after']
								.map((side) => commandOn(recorded.command, COMMIT_OF[side]))
								.join('\n'),
						},
						...listOf(recorded.files).map(({ path, text }) => ({ name: path, text })),
					],
				},
			]
		: [];
}

/**
 * Returns what each diagram and each table of fields states, with the code that the boxes name.
 *
 * @param {Record<string, any>} data The data, without a mistake in its form.
 * @param {import('../../project/commits.mjs').Commits} commits The two commits.
 * @returns {Promise<import('./proofs.mjs').Entry[]>} One entry for each diagram, for each record and stage,
 *     and for the program that sends records.
 */
export async function proveDiagrams(data, commits) {
	const diagrams = await Promise.all(
		diagramsOf(data).map(async ({ path, side, graph }) => {
			const places = graph.nodes.flatMap(({ label, files }) =>
				listOf(files).map(({ path: file, lines }) => ({ label, file, lines })),
			);
			const evidence = await Promise.all(
				places.map(({ label, ...place }) => readLines(commits, side, label, place)),
			);

			return {
				path,
				text: describe(graph, side),
				isCompound: true,
				evidence: evidence.length > 0 ? evidence : [side ? NO_CODE : IDEA],
			};
		}),
	);

	return [
		...diagrams,
		...(await proveRecords(data, commits)),
		...(await proveStages(data, commits)),
		...proveProgram(data),
	];
}
