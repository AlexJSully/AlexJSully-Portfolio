// The form of the architecture comparison, with its walks and its data, and its checks.
import { compareRecord } from '../record-changes.mjs';
import { checkCovers } from './change.mjs';
import { checkPlace, listOf } from './checker.mjs';
import { EXAMPLE_GRAPH, GRAPH_RULE, checkGraph } from './graph.mjs';
import { checkRecorded } from './recorded.mjs';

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
const MAX_SKIP = 200;
const SAMPLE = { fewestBoxes: 2, lines: 8, characters: 36 };

/** A character that takes the room of two others in a sample. */
const WIDE_CHARACTER =
	/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uff60]/gu;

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
			check.prose(node.why, `${at}.why`, MAX_WHY);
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
function checkWalk(check, data, path, fields = []) {
	check.list(data.walk, `${path}.walk`, WALK.fewest, WALK.most).forEach((step, index) => {
		const at = `${path}.walk[${index}]`;

		check.keys(step, at, ['title', 'from', 'to', ...SIDES, ...fields]);
		check.prose(step.title, `${at}.title`, MAX_STEP_TITLE);
		SIDES.forEach((side) => check.prose(step[side], `${at}.${side}`, MAX_STEP_TEXT));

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

/** Checks one line of made-up data, which has to look in the picture as it is written. */
function checkSampleLine(check, line, path) {
	if (!check.text(line, path, SAMPLE.characters)) {
		return;
	}

	const room = line.replace(WIDE_CHARACTER, 'xx').length;

	if (/[\r\n]/.test(line)) {
		check.add(path, 'holds a line break: make each line an item of its own');
	}

	if (line.includes('\t')) {
		check.add(path, 'holds a tab: indent with spaces');
	}

	if (room > SAMPLE.characters) {
		check.add(
			path,
			`takes the room of ${room} characters, and the limit is ${SAMPLE.characters}, because a Chinese, Japanese or Korean character counts as two`,
		);
	}
}

/** Checks the made-up data in the boxes of one side. */
function checkSamples(check, graph, path) {
	const nodes = listOf(graph?.nodes);

	nodes.forEach((node, index) => {
		if (node?.sample === undefined) {
			return;
		}

		const at = `${path}.nodes[${index}].sample`;

		if (node.shape === 'decision') {
			check.add(at, 'does not fit in a decision: show the data in the box before or after it');
		}

		check
			.list(node.sample, at, 1, SAMPLE.lines)
			.forEach((line, position) => checkSampleLine(check, line, `${at}[${position}]`));
	});
}

/**
 * Returns the names of the boxes, their data and the arrows of a side as one text. It leaves out what may differ though
 * the data does not, such as the words on an arrow and the kind of a box.
 */
function flowOf(graph) {
	return [
		...listOf(graph?.nodes).map((node) => [node?.id, node?.label, ...listOf(node?.sample)]),
		...listOf(graph?.edges).map((edge) => [edge?.from, edge?.to, edge?.record]),
	]
		.map((entry) => JSON.stringify(entry))
		.sort()
		.join('\n');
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

/** Checks how data flows, what it holds and how it is read, and that one of them changes. */
function checkData(check, data, path) {
	const known = check.problems.length;

	check.keys(data, path, ['summary', ...SIDES, 'records', 'walk', 'ends', 'recorded']);
	check.prose(data.summary, `${path}.summary`, 400);

	const { records: listed = [] } = data;
	const records = check.list(listed, `${path}.records`, 0, MAX_RECORDS);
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
		checkGraph(check, data[side], `${path}.${side}`, { node: ['sample'], edge: ['record'] });
		checkSamples(check, data[side], `${path}.${side}`);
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

	const shown = SIDES.flatMap((side) => listOf(data[side]?.nodes).filter((node) => node?.sample));

	if (new Set(shown.map(({ id }) => id)).size < SAMPLE.fewestBoxes) {
		check.add(
			path,
			`needs a \`sample\` in ${SAMPLE.fewestBoxes} boxes or more, so that a reader sees the data that goes in and what comes out`,
		);
	}

	checkMoves(check, data, path);
	checkWalk(check, data, path);
	checkEnds(check, data, `${path}.ends`);

	if (
		check.problems.length === known &&
		flowOf(data.before) === flowOf(data.after) &&
		records.every((record) => compareRecord(record).every(({ status }) => status === 'same'))
	) {
		check.add(
			path,
			'shows no change: every box holds the same sample on both sides, and every record has the same fields and goes the same way. Use an input that the change treats differently, or write {"skip": "the reason"} when there is none',
		);
	}
}

const EXAMPLE_PART = { why: '', files: [{ path: '', lines: [1, 20] }] };
const EXAMPLE_NODES = EXAMPLE_GRAPH.nodes.map((node) =>
	node.kind === 'context' ? node : { ...node, ...EXAMPLE_PART },
);
const EXAMPLE_SAMPLES = { form: ['mail: sam'], api: ['mail: sam', 'known: yes'] };
const EXAMPLE_STEP = { title: '', from: 'form', to: 'api', before: '', after: '' };
const EXAMPLE_FLOW = {
	nodes: EXAMPLE_GRAPH.nodes.map((node) => ({ ...node, sample: EXAMPLE_SAMPLES[node.id] })),
	edges: EXAMPLE_GRAPH.edges.map((edge) => ({ ...edge, record: 'order' })),
};

/** What to fill in, what the form does not show, and how it is checked. */
export const architecture = {
	form: {
		covers: [''],
		title: '',
		summary: '',
		before: { ...EXAMPLE_GRAPH, nodes: EXAMPLE_NODES, points: [''] },
		after: { nodes: [], edges: [], points: [] },
		walk: [{ ...EXAMPLE_STEP, dataStep: 1 }],
		terms: [{ term: '', meaning: '' }],
		data: {
			summary: '',
			before: EXAMPLE_FLOW,
			after: { nodes: [], edges: [] },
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
		`Architecture: \`after\` is filled in like \`before\`. A part that is new, changed or removed says in \`why\`, up to ${MAX_WHY} characters, why the pull request does that. A part on both sides needs it once. \`files\` names up to ${MAX_PLACES} places, whose \`lines\` may be left out: of the head commit on a part of \`after\`, and of the base commit on a part of \`before\`. \`points\` holds up to ${MAX_POINTS} sentences for each side.`,
		`\`walk\` has ${WALK.fewest} to ${WALK.most} steps, and follows a \`situation\` that it covers from start to end. Each goes along an arrow, in either direction, that joins \`from\` and \`to\` on at least one side. \`before\` and \`after\` say in up to ${MAX_STEP_TEXT} characters what happens there, with the same text in both where nothing changes. \`terms\` holds up to ${MAX_TERMS}, and may be left out.`,
		`\`data\` is needed whenever the change alters how data is read, interpreted, checked, transformed, stored or sent, even when no field changes. Otherwise it is \`{"skip": "the reason"}\`, up to ${MAX_SKIP} characters, which the user is told. \`sample\` is made-up data as it is at a box, never a real value: up to ${SAMPLE.lines} lines of ${SAMPLE.characters} characters, each an item of the list, in ${SAMPLE.fewestBoxes} boxes or more, with spaces to indent. A Chinese, Japanese or Korean character counts as two. Follow one input that is in the \`situation\` of a behaviour it covers, and write equal lines alike on both sides, because the page marks each line that is gone, new or moved. Its \`walk\` has the same form.`,
		'`"ends":{"start":"","end":""}` in `data` names the box where something goes in and the box where the result comes out, such as an archive and what is loaded from it. Leave it out where nothing passes through, as in a loop, a cache or a schedule.',
		`\`dataStep\` on a step of the architecture's own \`walk\` is the number of the step in \`data.walk\` that happens then, which the page shows beside it, or null where none does. Leave it out when \`data\` is skipped.`,
		`\`records\` of \`data\` may be left out, and is for data whose fields change: up to ${MAX_RECORDS}, each with up to ${MAX_FIELDS} fields \`before\` and \`after\`, or null on the side without it. An arrow may name the \`record\` it carries. \`example\` is made up, and \`was\` is the earlier name of a renamed field.`,
	],
	/** Returns the behaviours it shows. */
	covers: ({ covers }) => covers,
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		checkCovers(check, data.covers, `${path}.covers`, context);
		check.keys(data, path, ['covers', 'title', 'summary', ...SIDES, 'walk', 'terms', 'data']);
		check.prose(data.title, `${path}.title`, 100);
		check.prose(data.summary, `${path}.summary`, 500);

		for (const side of SIDES) {
			checkGraph(check, data[side], `${path}.${side}`, { node: ['why', 'files'] });
			check
				.list(data[side]?.points, `${path}.${side}.points`, 0, MAX_POINTS)
				.forEach((point, index) => check.prose(point, `${path}.${side}.points[${index}]`, 200));
		}

		const { terms = [] } = data;
		const flow = typeof data.data === 'object' && !Array.isArray(data.data) ? data.data : null;
		const isSkipped = flow !== null && 'skip' in flow;
		const steps = isSkipped ? 0 : listOf(flow?.walk).length;

		await checkParts(check, data, path, context);
		checkMoves(check, data, path);
		checkWalk(check, data, path, ['dataStep']);

		if (flow) {
			listOf(data.walk).forEach((step, index) =>
				checkDataStep(check, step ?? {}, `${path}.walk[${index}].dataStep`, steps),
			);
		}

		check.list(terms, `${path}.terms`, 0, MAX_TERMS).forEach((item, index) => {
			const at = `${path}.terms[${index}]`;

			check.keys(item, at, ['term', 'meaning']);
			check.text(item.term, `${at}.term`, MAX_NAME);
			check.prose(item.meaning, `${at}.meaning`, 200);
		});

		if (isSkipped) {
			check.keys(flow, `${path}.data`, ['skip']);
			check.text(flow.skip, `${path}.data.skip`, MAX_SKIP);
		} else if (flow) {
			checkData(check, flow, `${path}.data`);
			await checkRecorded(check, flow, `${path}.data.recorded`, context);
		} else {
			check.add(
				`${path}.data`,
				`${data.data ? 'must be an object' : 'is missing'}: show how the data flows, or write {"skip": "the reason"} when the change treats all data as before`,
			);
		}
	},
};
