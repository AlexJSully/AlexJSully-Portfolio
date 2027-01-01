// The form of the architecture comparison, with its walks and its data, and its checks.
import { holdsName } from '../code-names.mjs';
import { linesAt } from '../excerpts.mjs';
import { DATA_SHAPES } from '../shapes.mjs';
import { checkCovers, plain } from './change.mjs';
import { COMMIT_OF, checkPlace, listOf } from './checker.mjs';
import { checkDifference, checkStepsDiffer } from './difference.mjs';
import { EXAMPLE_GRAPH, GRAPH_RULE, KINDS, checkGraph } from './graph.mjs';
import { checkRecorded, recorded } from './recorded.mjs';

const SIDES = ['before', 'after'];

/** How a pull request can affect a part. The code of an affected one stays, and another result comes out of it. */
const PART_KINDS = [...KINDS, 'affected'];

/** The fields of a diagram. */
const GRAPH_FIELDS = ['nodes', 'edges', 'groups'];

/** Limits of the form: how many entries each list holds, and how many characters each text has. */
const MAX_WHY = 200;
const MAX_PLACES = 3;
const WALK = { fewest: 2, most: 8 };
const DATA_WALK = { fewest: 1, most: 8 };
const MAX_STEP_TITLE = 60;
const MAX_STEP_TEXT = 200;
const MAX_RECORDS = 4;
const MAX_FIELDS = 12;
const MAX_NAME = 40;
const MAX_SKIP = 200;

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
		const { files = [] } = node;
		const places = check.list(files, `${at}.files`, 0, MAX_PLACES);

		if (node.why) {
			check.statement(node.why, `${at}.why`, MAX_WHY, {
				beside: places.map(({ path: file, lines }) =>
					lines ? { file, side: COMMIT_OF[side], lines } : { patch: file },
				),
				about: node.label,
			});
		} else if (
			node.kind !== 'context' &&
			!parts.some((other) => other.node.id === node.id && typeof other.node.why === 'string' && other.node.why)
		) {
			check.add(`${at}.why`, `says nothing, though the part is ${node.kind}: say why the pull request does that`);
		}

		await Promise.all(
			places.map((place, index) => {
				const placeAt = `${at}.files[${index}]`;

				check.keys(place, placeAt, ['path', 'lines']);

				return checkPlace(
					check,
					{ file: place.path, side: COMMIT_OF[side], lines: place.lines },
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

/** Checks that a part on both sides stays in its boundary, because it has one place in the picture. */
function checkMoves(check, { before, after }, path) {
	listOf(after?.nodes).forEach((node, index) => {
		const earlier = listOf(before?.nodes).find((other) => other?.id && other.id === node?.id);

		if (earlier && earlier.group !== node.group) {
			check.add(
				`${path}.after.nodes[${index}].group`,
				'differs from the group before: give the part another `id` where it moves, as `removed` before and `new` after',
			);
		}
	});
}

/** Returns whether an arrow joins two parts, in either direction, on a side of a comparison. */
function isJoined({ before, after }, from, to) {
	return [before, after].some((graph) =>
		listOf(graph?.edges).some(
			(edge) => (edge?.from === from && edge.to === to) || (edge?.from === to && edge.to === from),
		),
	);
}

/** Checks that a step of the parts names the step of the data that belongs to it, or says that there is none. */
function checkDataStep(check, { dataStep }, path, steps) {
	if (steps === 0) {
		if (dataStep !== undefined && dataStep !== null) {
			check.add(path, 'names a step of the data, but there is no data diagram');
		}
	} else if (dataStep !== null && !(Number.isInteger(dataStep) && dataStep >= 1 && dataStep <= steps)) {
		check.add(
			path,
			`must be the number of the step in \`data.walk\` that shows the data of this step, from 1 to ${steps}, or null where none does`,
		);
	}
}

/** Checks the steps of a walk against the arrows of its diagram. `fields` are those a step has beside the usual ones. */
function checkWalk(check, data, path, fields, { fewest, most } = WALK) {
	check.list(data.walk, `${path}.walk`, fewest, most).forEach((step, index) => {
		const at = `${path}.walk[${index}]`;

		check.keys(step, at, ['title', 'from', 'to', ...SIDES, ...fields]);
		check.prose(step.title, `${at}.title`, MAX_STEP_TITLE);
		SIDES.forEach((side) => check.statement(step[side], `${at}.${side}`, MAX_STEP_TEXT, { about: step.title }));

		if (!isJoined(data, step.from, step.to)) {
			check.add(at, `no arrow of \`before\` or \`after\` joins "${step.from}" and "${step.to}"`);
		}
	});
}

/** Checks the fields of a record on one side, each of which has to stand in the code that defines the record. */
async function checkFields(check, version, path, { side, earlier, context }) {
	if (version === null) {
		return;
	}

	const { file, lines } = version ?? {};
	const names = new Set();
	const known = check.problems.length;

	check.keys(version, path, ['file', 'lines', 'fields']);
	await checkPlace(
		check,
		{ file, lines, side },
		{ file: `${path}.file`, lines: `${path}.lines`, removed: 'name removed code in `before`' },
		context,
	);

	const content = check.problems.length === known ? await context.getFile(side, file) : null;
	const shown = content === null ? undefined : linesAt(content, lines).join('\n');

	check.list(version?.fields, `${path}.fields`, 1, MAX_FIELDS).forEach((field, index) => {
		const at = `${path}.fields[${index}]`;

		check.keys(field, at, ['name', 'type', ...(earlier ? ['was'] : [])]);
		check.text(field.type, `${at}.type`, MAX_NAME);

		if (check.text(field.name, `${at}.name`, MAX_NAME)) {
			// The name of a value inside another one, such as `address.city`, ends with the name that the code gives it.
			const [own] = field.name
				.split(/[.[\]]+/)
				.filter(Boolean)
				.slice(-1);

			if (names.has(field.name)) {
				check.add(`${at}.name`, `"${field.name}" is used twice`);
			}

			if (shown !== undefined && own && !holdsName(shown, own)) {
				check.add(
					`${at}.name`,
					`"${field.name}" is not in lines ${lines.join(' to ')} of ${file}; point to the lines that define the record`,
				);
			}
		}

		if (field.was && !earlier?.includes(field.was)) {
			check.add(`${at}.was`, `"${field.was}" is not a field of this record before`);
		}

		names.add(field.name);
	});
}

/** Checks the boxes where the data starts and ends. Most flows name none. */
function checkEnds(check, { ends, before, after }, path) {
	if (ends === undefined) {
		return;
	}

	const has = (graph, id) => listOf(graph?.nodes).some((node) => node?.id === id);

	check.keys(ends, path, ['start', 'end']);
	['start', 'end'].forEach((name) => {
		if (![before, after].some((graph) => has(graph, ends?.[name]))) {
			check.add(`${path}.${name}`, `${JSON.stringify(ends?.[name])} is not the id of a box in the data diagram`);
		}
	});

	if (ends?.start !== undefined && ends.start === ends.end) {
		check.add(path, 'names one box twice: leave `ends` out where the data goes around');
	}
}

/** Checks where data goes, and how records are sent along that way. Only the run says what the data becomes. */
async function checkData(check, data, path, context) {
	check.keys(data, path, ['summary', ...SIDES, 'records', 'walk', 'ends', 'recorded']);
	check.statement(data.summary, `${path}.summary`, 400);

	const { records: listed = [] } = data;
	const records = check.list(listed, `${path}.records`, 0, MAX_RECORDS);
	const ids = records.map(({ id }) => id);

	for (const [index, record] of records.entries()) {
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

		await checkFields(check, record.before, `${at}.before`, { side: 'base', earlier: null, context });
		await checkFields(check, record.after, `${at}.after`, { side: 'head', earlier, context });
	}

	for (const side of SIDES) {
		check.keys(data[side], `${path}.${side}`, GRAPH_FIELDS);
		checkGraph(check, data[side], `${path}.${side}`, { edge: ['record'], shapes: DATA_SHAPES });
		listOf(data[side]?.edges).forEach((edge, index) => {
			if (edge?.record === undefined) {
				return;
			}

			const at = `${path}.${side}.edges[${index}].record`;
			const record = records.find(({ id }) => id === edge.record);

			if (!record) {
				check.add(at, `"${edge.record}" is not the id of a record`);
			} else if (record[side] === null) {
				check.add(at, `"${edge.record}" has no fields ${side}`);
			}
		});
	}

	checkMoves(check, data, path);
	checkWalk(check, data, path, [], DATA_WALK);
	checkEnds(check, data, `${path}.ends`);
	await checkRecorded(check, data, `${path}.recorded`, context);
}

const EXAMPLE_PART = { why: '', files: [{ path: '', lines: [1, 20] }] };
const EXAMPLE_NODES = EXAMPLE_GRAPH.nodes.map((node) =>
	node.kind === 'context' ? node : { ...node, ...EXAMPLE_PART },
);
const EXAMPLE_STEP = { title: '', from: 'form', to: 'api', before: '', after: '' };
const EXAMPLE_FLOW = {
	nodes: [
		{ id: 'form', label: '', detail: '', shape: 'document', kind: 'context' },
		{ id: 'accepted', label: '', detail: '', shape: 'object', kind: 'changed' },
	],
	edges: [{ from: 'form', to: 'accepted', label: '', record: 'order' }],
};

/** The diagram of the data, which a change needs that names some in `change`. */
export const dataFlow = {
	form: {
		summary: '',
		before: EXAMPLE_FLOW,
		after: { nodes: [], edges: [] },
		records: [
			{
				id: 'order',
				name: '',
				before: { file: '', lines: [1, 9], fields: [{ name: 'mail', type: 'string' }] },
				after: { file: '', lines: [1, 9], fields: [{ name: 'email', type: 'string', was: 'mail' }] },
			},
		],
		walk: [{ ...EXAMPLE_STEP, to: 'accepted' }],
		recorded: recorded.form,
	},
	rules: [
		`\`data\` is needed whenever the change alters how data is read, interpreted, checked, transformed, stored or sent, **even when no field, part or arrow changes**: a parser that takes one more spelling, a check that now sees a value it missed, a rounding fix, a new column. Only where the same input gives the same data at every place, as after a rename, or where the code cannot run here, it is \`{"skip": "the reason"}\`, up to ${MAX_SKIP} characters with its source, which the page shows.`,
		`It tells the story of a few records: what goes in, what comes out, and what is refused, on both commits. Its boxes are the data and nothing else: a record, a file or a store, never a function, a script or a service. What works on the data stands on the arrow. \`shape\` is one of ${DATA_SHAPES.join(', ')}. **You never write what a box holds**: scripts send synthetic records through the code of both commits, and the page shows what comes out, before beside after. Its \`walk\` has 1 to ${WALK.most} steps of the same form as the architecture's own.`,
		...recorded.rules,
		`When \`build\` says that the records show no difference, or that nothing passes a check, the input or the set-up is wrong. Read the format and the code again, and never change what the program prints.`,
		`\`"ends":{"start":"","end":""}\` in \`data\` names the box where something goes in and the box where the result comes out, such as an archive and what is loaded from it. Leave it out where nothing passes through, as in a loop, a cache or a schedule.`,
		`Add \`"dataStep"\` to each step of the architecture's own \`walk\`: the number of the step in \`data.walk\` that happens then, or null where none does.`,
		`\`records\` of \`data\` may be left out, and is for data whose fields change: up to ${MAX_RECORDS}, each with up to ${MAX_FIELDS} fields \`before\` and \`after\`, or null on the side without it. \`file\` and \`lines\` are where that commit defines the record, and every \`name\` has to stand there. An arrow may name the \`record\` it carries. \`was\` is the earlier name of a renamed field.`,
	],
};

/** What to fill in, what the form does not show, and how it is checked. */
export const architecture = {
	form: {
		covers: [''],
		title: '',
		summary: '',
		before: { ...EXAMPLE_GRAPH, nodes: EXAMPLE_NODES },
		after: { nodes: [], edges: [] },
		walk: [EXAMPLE_STEP],
		data: { skip: '' },
	},
	rules: [
		`Architecture: a page from which a reviewer learns the change. A move to another framework, build tool or host is architecture, and so is **a rule that the parts follow, however few lines it takes**: which source wins, the order of things, a default, a fallback, when something runs, and what is cached, accepted or refused. Skip it only when the parts, the data and these rules all stay the same.`,
		`\`before\` and \`after\` show the same system, are filled in alike, and have to differ. Where a rule changes and every part stays, the difference stands in the \`detail\` of the part that follows it: what it does on each commit, such as "Refuses an empty name" and "Takes any name". A part on both sides has the same \`id\` on both, which keeps its box in one place. One that replaces another takes its \`id\`, as \`removed\` before and \`new\` after, and so does one that changes its group.`,
		`A part has one more kind than other boxes, \`affected\`: its code stays, and another result comes out of it, which its \`detail\` says on each side. A \`changed\` part differs in its label, detail, shape or arrows, and a \`context\` part in none of the first three.`,
		`A part of any kind but \`context\` says in \`why\`, up to ${MAX_WHY} characters and with the mark of a source, why the pull request does that, or why its result differs. A part on both sides needs it once. \`files\` names up to ${MAX_PLACES} places, whose \`lines\` may be left out: of the head commit on a part of \`after\`, and of the base commit on a part of \`before\`.`,
		`\`walk\` has ${WALK.fewest} to ${WALK.most} steps, and follows one real action, such as one order being placed, through a \`situation\` that it covers from start to end. Each goes along an arrow, in either direction, that joins \`from\` and \`to\` on at least one side. \`before\` and \`after\` say in up to ${MAX_STEP_TEXT} characters what happens there, each with the mark of a source, and with the same text in both where nothing changes. At least one step differs.`,
		GRAPH_RULE,
	],
	/** Returns the behaviours it shows. */
	covers: ({ covers }) => covers,
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		checkCovers(check, data.covers, `${path}.covers`, context);
		const { result, ...known } = data;

		if (result !== undefined) {
			check.add(`${path}.result`, 'is not shown on any page: delete it');
		}

		check.keys(known, path, ['covers', 'title', 'summary', ...SIDES, 'walk', 'data']);
		check.prose(data.title, `${path}.title`, 100);
		check.statement(data.summary, `${path}.summary`, 500);

		for (const side of SIDES) {
			check.keys(data[side], `${path}.${side}`, GRAPH_FIELDS);
			checkGraph(check, data[side], `${path}.${side}`, { node: ['why', 'files'], kinds: PART_KINDS });
		}

		const flow = typeof data.data === 'object' && !Array.isArray(data.data) ? data.data : null;
		const isSkipped = flow !== null && 'skip' in flow;
		const steps = isSkipped ? 0 : listOf(flow?.walk).length;

		await checkParts(check, data, path, context);
		checkMoves(check, data, path);
		checkDifference(check, data, path);
		checkWalk(check, data, path, ['dataStep']);
		checkStepsDiffer(check, data.walk, `${path}.walk`);

		if (flow) {
			listOf(data.walk).forEach((step, index) =>
				checkDataStep(check, step ?? {}, `${path}.walk[${index}].dataStep`, steps),
			);
		}

		if (isSkipped) {
			check.keys(flow, `${path}.data`, ['skip']);
			check.statement(flow.skip, `${path}.data.skip`, MAX_SKIP);
		} else if (flow) {
			await checkData(check, flow, `${path}.data`, context);
		} else {
			check.add(
				`${path}.data`,
				`${data.data ? 'must be an object' : 'is missing'}: show how the data flows, or write {"skip": "the reason"} when the change treats all data as before`,
			);
		}
	},
};
