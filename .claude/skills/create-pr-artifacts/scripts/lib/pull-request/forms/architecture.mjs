// The form of the architecture comparison, with its walks and its data, and its checks.
import { compareRecord } from '../record-changes.mjs';
import { checkPlace } from './checker.mjs';
import { EXAMPLE_GRAPH, GRAPH_RULE, checkGraph } from './graph.mjs';

const SIDES = ['before', 'after'];
const COMMIT = { before: 'base', after: 'head' };

/** Limits of the form: how many entries each list holds, and how many characters each text has. */
const MAX_POINTS = 5;
const MAX_WHY = 200;
const MAX_PLACES = 3;
const WALK = { fewest: 2, most: 8 };
const MAX_STEP_TITLE = 60;
const MAX_STEP_TEXT = 200;
const MAX_TERMS = 5;
const MAX_RECORDS = 4;
const MAX_FIELDS = 12;
const MAX_NAME = 40;
const MAX_EXAMPLE = 60;

const listOf = (value) => (Array.isArray(value) ? value : []);

/** Checks the code that a part names, and that every part that differs says why. */
async function checkParts(check, data, path, context) {
	const parts = SIDES.flatMap((side) =>
		listOf(data[side]?.nodes).map((node, index) => ({
			side,
			node: node ?? {},
			at: `${path}.${side}.nodes[${index}]`,
		})),
	);

	const checkPart = async ({ side, node, at }) => {
		if (node.why) {
			check.text(node.why, `${at}.why`, MAX_WHY);
		} else if (
			node.kind !== 'context' &&
			!parts.some((other) => other.node.id === node.id && typeof other.node.why === 'string' && other.node.why)
		) {
			check.add(`${at}.why`, `says nothing, though the part is ${node.kind}: say why the pull request does that`);
		}

		const places = check.list(node.files ?? [], `${at}.files`, 0, MAX_PLACES);

		await Promise.all(
			places.map((place, index) => {
				const placeAt = `${at}.files[${index}]`;

				check.keys(place, placeAt, ['path', 'lines']);

				return checkPlace(
					check,
					{ file: place.path, side: COMMIT[side], lines: place.lines },
					{
						file: `${placeAt}.path`,
						lines: `${placeAt}.lines`,
						removed: 'name removed code on the part in `before`',
						wholeFile: place.lines === undefined,
					},
					context,
				);
			}),
		);
	};

	await Promise.all(parts.map(checkPart));
}

/** Returns whether an arrow joins two parts, in either direction, on a side of a comparison. */
function isJoined({ before, after }, from, to) {
	return [before, after].some((graph) =>
		listOf(graph?.edges).some(
			(edge) => (edge?.from === from && edge.to === to) || (edge?.from === to && edge.to === from),
		),
	);
}

/** Checks the steps of a walk against the arrows of its diagram. */
function checkWalk(check, data, path) {
	check.list(data.walk, `${path}.walk`, WALK.fewest, WALK.most).forEach((step, index) => {
		const at = `${path}.walk[${index}]`;

		check.keys(step, at, ['title', 'from', 'to', ...SIDES]);
		check.text(step.title, `${at}.title`, MAX_STEP_TITLE);
		SIDES.forEach((side) => check.text(step[side], `${at}.${side}`, MAX_STEP_TEXT));

		if (!isJoined(data, step.from, step.to)) {
			check.add(at, `no arrow of \`before\` or \`after\` joins "${step.from}" and "${step.to}"`);
		}
	});
}

/** Checks the fields of a record on one side. */
function checkFields(check, version, path, earlier) {
	if (version === null) {
		return;
	}

	const names = new Set();

	check.keys(version, path, ['fields']);
	check.list(version?.fields, `${path}.fields`, 1, MAX_FIELDS).forEach((field, index) => {
		const at = `${path}.fields[${index}]`;

		check.keys(field, at, ['name', 'type', 'example', ...(earlier ? ['was'] : [])]);
		check.text(field.type, `${at}.type`, MAX_NAME);

		if (check.text(field.name, `${at}.name`, MAX_NAME) && names.has(field.name)) {
			check.add(`${at}.name`, `"${field.name}" is used twice`);
		}

		if (field.example) {
			check.text(field.example, `${at}.example`, MAX_EXAMPLE);
		}

		if (field.was && !earlier?.includes(field.was)) {
			check.add(`${at}.was`, `"${field.was}" is not a field of this record before`);
		}

		names.add(field.name);
	});
}

/** Returns the parts and the arrows of a side as one text, which is equal for sides that differ only in arrow labels. */
function flowOf(graph) {
	return [
		...listOf(graph?.nodes).map((node) => [node?.id, node?.kind, node?.label]),
		...listOf(graph?.edges).map((edge) => [edge?.from, edge?.to, edge?.record]),
	]
		.map((entry) => entry.join(' > '))
		.sort()
		.join('\n');
}

/** Checks how data flows and what it holds, and that either of them changes. */
function checkData(check, data, path) {
	const known = check.problems.length;

	check.keys(data, path, ['summary', ...SIDES, 'records', 'walk']);
	check.text(data.summary, `${path}.summary`, 400);

	const records = check.list(data.records, `${path}.records`, 1, MAX_RECORDS);
	const ids = records.map(({ id }) => id);

	records.forEach((record, index) => {
		const at = `${path}.records[${index}]`;
		const earlier = listOf(record.before?.fields).map((field) => field?.name);

		check.keys(record, at, ['id', 'name', ...SIDES]);
		check.text(record.name, `${at}.name`, MAX_NAME);

		if (check.text(record.id, `${at}.id`, MAX_NAME) && ids.indexOf(record.id) !== index) {
			check.add(`${at}.id`, `"${record.id}" is used twice`);
		}

		if (record.before === null && record.after === null) {
			check.add(at, 'needs its fields before, after, or both');
		}

		checkFields(check, record.before, `${at}.before`, null);
		checkFields(check, record.after, `${at}.after`, earlier);
	});

	for (const side of SIDES) {
		checkGraph(check, data[side], `${path}.${side}`, { edge: ['record'] });
		listOf(data[side]?.edges).forEach((edge, index) => {
			const at = `${path}.${side}.edges[${index}].record`;
			const record = records.find(({ id }) => id === edge?.record);

			if (!record) {
				check.add(at, `"${edge?.record}" is not the id of a record`);
			} else if (record[side] === null) {
				check.add(at, `"${edge.record}" has no fields ${side}`);
			}
		});
	}

	checkWalk(check, data, path);

	if (
		check.problems.length === known &&
		flowOf(data.before) === flowOf(data.after) &&
		records.every((record) => compareRecord(record).every(({ status }) => status === 'same'))
	) {
		check.add(
			path,
			'shows no change: every record has the same fields and goes the same way between the same parts. Leave out `data`',
		);
	}
}

const EXAMPLE_PART = { why: '', files: [{ path: '', lines: [1, 20] }] };
const EXAMPLE_NODES = EXAMPLE_GRAPH.nodes.map((node) =>
	node.kind === 'context' ? node : { ...node, ...EXAMPLE_PART },
);
const EXAMPLE_STEP = { title: '', from: 'form', to: 'api', before: '', after: '' };
const EXAMPLE_FLOW = {
	nodes: EXAMPLE_GRAPH.nodes,
	edges: EXAMPLE_GRAPH.edges.map((edge) => ({ ...edge, record: 'order' })),
};

/** What to fill in, what the form does not show, and how it is checked. */
export const architecture = {
	form: {
		title: '',
		summary: '',
		before: { ...EXAMPLE_GRAPH, nodes: EXAMPLE_NODES, points: [''] },
		after: { ...EXAMPLE_GRAPH, nodes: EXAMPLE_NODES, points: [''] },
		walk: [EXAMPLE_STEP],
		terms: [{ term: '', meaning: '' }],
		data: {
			summary: '',
			before: EXAMPLE_FLOW,
			after: EXAMPLE_FLOW,
			records: [
				{
					id: 'order',
					name: '',
					before: { fields: [{ name: 'mail', type: 'string', example: '' }] },
					after: { fields: [{ name: 'email', type: 'string', example: '', was: 'mail' }] },
				},
			],
			walk: [EXAMPLE_STEP],
		},
	},
	rules: [
		GRAPH_RULE,
		`Architecture: a part that is new, changed or removed says in \`why\`, up to ${MAX_WHY} characters, why the pull request does that. A part on both sides needs it once. \`files\` names up to ${MAX_PLACES} places, whose \`lines\` may be left out: of the head commit on a part of \`after\`, and of the base commit on a part of \`before\`. \`points\` holds up to ${MAX_POINTS} sentences for each side.`,
		`\`walk\` has ${WALK.fewest} to ${WALK.most} steps. Each goes along an arrow, in either direction, that joins \`from\` and \`to\` on at least one side. \`before\` and \`after\` say in up to ${MAX_STEP_TEXT} characters what happens there, with the same text in both where nothing changes. \`terms\` holds up to ${MAX_TERMS}, and may be left out.`,
		`\`data\` is left out unless the change alters what data holds, where it comes from, or where it goes. Every arrow names the \`record\` it carries. \`records\` holds up to ${MAX_RECORDS}, each with up to ${MAX_FIELDS} fields \`before\` and \`after\`, or null on the side without it. \`example\` is made up, never a real value, and \`was\` is the earlier name of a renamed field. The page works out what is new, removed, renamed or of another type. Its \`walk\` has the same form.`,
	],
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		check.keys(data, path, ['title', 'summary', ...SIDES, 'walk', 'terms', 'data']);
		check.text(data.title, `${path}.title`, 100);
		check.text(data.summary, `${path}.summary`, 500);

		for (const side of SIDES) {
			checkGraph(check, data[side], `${path}.${side}`, { node: ['why', 'files'] });
			check
				.list(data[side]?.points, `${path}.${side}.points`, 0, MAX_POINTS)
				.forEach((point, index) => check.text(point, `${path}.${side}.points[${index}]`, 200));
		}

		await checkParts(check, data, path, context);
		checkWalk(check, data, path);
		check.list(data.terms ?? [], `${path}.terms`, 0, MAX_TERMS).forEach((item, index) => {
			const at = `${path}.terms[${index}]`;

			check.keys(item, at, ['term', 'meaning']);
			check.text(item.term, `${at}.term`, MAX_NAME);
			check.text(item.meaning, `${at}.meaning`, 200);
		});

		if (data.data) {
			checkData(check, data.data, `${path}.data`);
		}
	},
};
