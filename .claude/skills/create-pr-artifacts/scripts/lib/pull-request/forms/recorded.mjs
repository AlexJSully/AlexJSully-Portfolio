// The part of the architecture form that sends synthetic records through both commits, and its checks.
import { COMMAND_RULE, checkAddedFiles, checkCommand, checkPlace, listOf } from './checker.mjs';
import { BLANK_FILE, BLANK_SERVICE, SERVICE_RULES, checkFiles, checkServices } from './situation.mjs';

/** The fewest and the most of each list, and the most characters of each text. */
const STAGES = { fewest: 2, most: 8 };
const INPUTS = { fewest: 2, most: 6 };
const MOST_READS = 3;
const MOST_LACKS = 3;
const MAX_WHY = 240;
const MAX_NAME = 60;

/** The most lines of a record, so that a reader takes in all of it. */
const MAX_LINES = 40;

/** What a stage does to the data. */
const ROLES = ['source', 'transform', 'filter', 'check', 'join', 'store', 'sink'];

/** The stages that decide which records go on. */
export const JUDGES = ['filter', 'check'];

/** The id of a box that a line of the command can name. */
const STAGE_ID = /^[a-z][\w-]*$/i;

/** The blank form. */
const FORM = {
	inputs: [{ name: '', path: 'demo/in/one.json', text: '', why: '', lacks: [''] }],
	reads: [{ box: '', path: 'demo/in/rules.txt', text: '', why: '' }],
	files: [BLANK_FILE],
	services: [BLANK_SERVICE],
	command: 'node demo/run.mjs',
	key: 'id',
	stages: [{ box: 'form', role: 'source', file: '', lines: [1, 1] }],
};

/** What to fill in, and what the form does not show. */
export const recorded = {
	form: FORM,
	rules: [
		`\`recorded\` of \`data\` fills the boxes. \`inputs\` are ${INPUTS.fewest} to ${INPUTS.most} synthetic records, which scripts send through the real code of both commits. **Learn the format before you write one**: read its official specification, the project's schema, docs and tests, find what makes a record valid and when the changed rule applies to it, and copy that form with new values. Never take a value from a real record. Each is a file of its own in the format of the project, with \`text\` of up to ${MAX_LINES} lines, and \`name\` is what \`key\` holds in it. \`why\` says in up to ${MAX_WHY} characters what the record is for and why the rule applies to it, or does not, and ends with a mark whose source says so: the specification, the docs, or the code that decides it. It calls another record by its name and never by its place, because the page lists first what the commits treat differently. \`lacks\` may name up to ${MOST_LACKS} fields that the record does not have on purpose. Take one that the change treats differently, one that differs from it in a single thing and gets through, and one that the change leaves alone.`,
		`\`reads\`, up to ${MOST_READS}, are what the code reads beside the records, such as a schema, a profile or settings, each in a \`box\` of its own. They are synthetic too, with the same \`why\`. Every box of the data diagram is a stage or one of these.`,
		`\`stages\` are ${STAGES.fewest} to ${STAGES.most} boxes, in the order in which the data passes them. The first is the \`source\`, and both commits have it. \`role\` is one of ${ROLES.join(', ')}, and \`file\` and \`lines\` are where the head commit does it, or the base commit for a box that only \`before\` has. Name the box after the data that comes out, such as "Accepted orders", and what does it on the arrow. For a ${JUDGES.join(' and a ')}, one record has to get through and another one not, on the same commit.`,
		'`command` prints, for each stage, one line with the records that come out of it: `stage <box>: [{"id":"a1","total":10}]`. A record of a text format is `{"id":"a1","text":"the whole text"}`. For records that a stage refuses it adds `refused <box>: {"a2":"no address"}`, with the words of the project\'s code and nothing else. The first stage prints each record as its file holds it. A name that comes twice from one stage is counted, and two records of one name that differ are refused. Usually `command` runs a small program in `files`, up to 3, that reads the files of `inputs`, calls the project\'s own functions one after another, and prints what they return. **It decides, filters, alters and explains nothing itself**, and `build` refuses it when a result is written in it. It leaves out the line of a box that a commit does not have. Where the commits need another call, `command` is `{"before":"","after":""}`, and the page says so. `key` is never altered.',
		COMMAND_RULE,
		...SERVICE_RULES,
	],
};

/** Returns the box with an id on each side of a data diagram. */
const boxesOf = ({ before, after }, id) =>
	[before, after].map((graph) => listOf(graph?.nodes).find((node) => node?.id === id));

/** Returns the only commit that has a box, or nothing when both do. */
function onlyIn([before, after]) {
	if (before && after) {
		return undefined;
	}

	return before ? 'base' : 'head';
}

/**
 * Returns the stages with the words of their boxes.
 *
 * @param {{ before: object, after: object, recorded: { stages: { box: string, role: string, file: string, lines: [number, number] }[] } }} data
 *     The data of an architecture form, without a mistake.
 * @returns {{ id: string, role: string, label: string, note?: string, file: string, lines: [number, number], only?: 'base' | 'head' }[]}
 *     The stages. `only` is the commit that alone has one.
 */
export function stagesOf(data) {
	return data.recorded.stages.map(({ box, role, file, lines }) => {
		const found = boxesOf(data, box);
		const { label, detail } = found[1] ?? found[0];

		return { id: box, role, label, note: detail, file, lines, only: onlyIn(found) };
	});
}

/**
 * Returns what the code reads beside the records, with the name of its box and the commit that alone has it.
 *
 * @param {{ before: object, after: object, recorded: { reads?: { box: string, path: string, text: string, why: string }[] } }} data
 *     The data of an architecture form, without a mistake.
 * @returns {{ box: string, label: string, path: string, text: string, why: string, only?: 'base' | 'head' }[]} What is read.
 */
export const readsOf = (data) =>
	listOf(data.recorded.reads).map((read) => {
		const found = boxesOf(data, read.box);

		return { ...read, label: (found[1] ?? found[0]).label, only: onlyIn(found) };
	});

/**
 * Returns every file that records need on both commits.
 *
 * @param {Record<string, any> | undefined} form The form.
 * @returns {{ path: string, text: string }[]} The records, what is read beside them, and the program.
 */
export const filesOf = (form) =>
	[form?.inputs, form?.reads, form?.files].flatMap(listOf).map(({ path, text }) => ({ path, text }));

/** Checks the stages against the boxes of the data diagram, and the code that each names. */
async function checkStages(check, data, path, context) {
	const used = listOf(data.recorded.stages).map((stage) => stage?.box);

	for (const [index, stage] of check.list(data.recorded.stages, path, STAGES.fewest, STAGES.most).entries()) {
		const at = `${path}[${index}]`;
		const found = boxesOf(data, stage.box);

		check.keys(stage, at, Object.keys(FORM.stages[0]));

		if (!found.some(Boolean)) {
			check.add(`${at}.box`, `${JSON.stringify(stage.box)} is not the id of a box in the data diagram`);
		} else if (!STAGE_ID.test(stage.box)) {
			check.add(`${at}.box`, 'must be a short name of letters, digits and dashes, here and in the diagram');
		} else if (used.indexOf(stage.box) !== index) {
			check.add(`${at}.box`, `"${stage.box}" is used twice`);
		} else if (index === 0 && !found.every(Boolean)) {
			check.add(`${at}.box`, 'is only on one side, and the records go into both commits there');
		}

		if (!ROLES.includes(stage.role)) {
			check.add(`${at}.role`, `must be one of ${ROLES.join(', ')}`);
		} else if ((stage.role === 'source') !== (index === 0)) {
			check.add(`${at}.role`, 'the first stage is the source, and no other one is');
		}

		await checkPlace(
			check,
			{ file: stage.file, lines: stage.lines, side: onlyIn(found) ?? 'head' },
			{
				file: `${at}.file`,
				lines: `${at}.lines`,
				removed: 'name a box that only `before` has for a stage that is gone',
			},
			context,
		);
	}
}

/** Reads the JSON of a file, and adds a problem when it is none. */
function readJson(check, text, path) {
	try {
		return JSON.parse(text);
	} catch (error) {
		check.add(path, `is not JSON (${error.message.replace(/\s+/g, ' ')})`);

		return null;
	}
}

/** Checks one file of synthetic data, and returns what it holds: a value of JSON, or its text. */
function checkSynthetic(check, item, path) {
	const { path: file, text, why } = item;

	checkAddedFiles(check, [{ path: file, text }], path, 1);
	check.statement(why, `${path}.why`, MAX_WHY, {
		beside: [{ name: `The synthetic data in ${file}`, form: text }],
		needsSource: true,
	});

	if (typeof text !== 'string' || !text.trim()) {
		return null;
	}

	if (text.trim().split('\n').length > MAX_LINES) {
		check.add(`${path}.text`, `has more than ${MAX_LINES} lines: leave out what the format does not need`);
	}

	return String(file).endsWith('.json') ? readJson(check, text, `${path}.text`) : text;
}

/** Returns whether a value has something at the end of a way, in any item of the lists that it passes. */
function reaches(value, [name, ...others]) {
	if (name === undefined) {
		return true;
	}

	return Array.isArray(value)
		? value.some((item) => reaches(item, [name, ...others]))
		: Object(value) === value && Object.hasOwn(value, name) && reaches(value[name], others);
}

/** Returns whether data has a field, or holds a word when it is a text. */
const hasField = (data, name) =>
	typeof data === 'string' ? data.includes(name) : reaches(data, [name]) || reaches(data, name.split('.'));

/** Checks the records that go in. */
function checkInputs(check, { inputs, key }, path) {
	const names = listOf(inputs).map((input) => input?.name);

	check.list(inputs, path, INPUTS.fewest, INPUTS.most).forEach((input, index) => {
		const at = `${path}[${index}]`;
		const { name, lacks = [] } = input;

		check.keys(input, at, Object.keys(FORM.inputs[0]));

		if (check.text(name, `${at}.name`, MAX_NAME) && names.indexOf(name) !== index) {
			check.add(`${at}.name`, `"${name}" is used twice`);
		}

		const data = checkSynthetic(check, input, at);

		if (typeof data === 'object' && data?.[key] !== undefined && String(data[key]) !== name) {
			check.add(
				`${at}.name`,
				`is not what \`${key}\` holds in the record, which is ${JSON.stringify(data[key])}`,
			);
		}

		check.list(lacks, `${at}.lacks`, 0, MOST_LACKS).forEach((field, place) => {
			if (check.text(field, `${at}.lacks[${place}]`, MAX_NAME) && data !== null && hasField(data, field)) {
				check.add(`${at}.lacks[${place}]`, `"${field}" is in the record`);
			}
		});
	});
}

/** Checks what the code reads beside the records, and that every box of the diagram shows data. */
function checkReads(check, data, path) {
	const { reads = [], stages } = data.recorded;
	const staged = listOf(stages).map((stage) => stage?.box);
	const boxes = listOf(reads).map((read) => read?.box);

	check.list(reads, `${path}.reads`, 0, MOST_READS).forEach((read, index) => {
		const at = `${path}.reads[${index}]`;

		check.keys(read, at, Object.keys(FORM.reads[0]));

		if (!boxesOf(data, read.box).some(Boolean)) {
			check.add(`${at}.box`, `${JSON.stringify(read.box)} is not the id of a box in the data diagram`);
		} else if (staged.includes(read.box) || boxes.indexOf(read.box) !== index) {
			check.add(`${at}.box`, `"${read.box}" is used twice`);
		}

		checkSynthetic(check, read, at);
	});

	const empty = new Set(
		[data.before, data.after]
			.flatMap((graph) => listOf(graph?.nodes).map((node) => node?.id))
			.filter((id) => ![...staged, ...boxes].includes(id)),
	);

	if (empty.size > 0) {
		check.add(
			path,
			`shows no data in ${[...empty].map((id) => `"${id}"`).join(', ')}: make each a stage or one of \`reads\`, or take the box out`,
		);
	}
}

/** Checks the command, which can differ between the commits. */
function checkCommands(check, command, path) {
	if (typeof command !== 'object' || command === null) {
		checkCommand(check, command, path);

		return;
	}

	check.keys(command, path, ['before', 'after']);
	checkCommand(check, command.before, `${path}.before`);
	checkCommand(check, command.after, `${path}.after`);
}

/**
 * Checks how records are followed, which a diagram of the data needs.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {Record<string, any>} data The data of an architecture form.
 * @param {string} path The path of the records in it.
 * @param {import('./checker.mjs').Context} context The pull request.
 */
export async function checkRecorded(check, data, path, context) {
	const { recorded: form } = data;

	if (typeof form !== 'object' || form === null || Array.isArray(form)) {
		check.add(
			path,
			`${form === undefined ? 'is missing' : 'must be its form'}: a diagram of the data shows only what the code of both commits does with synthetic records. Where that code cannot run here, write {"skip": "the reason"} in place of \`data\``,
		);

		return;
	}

	check.keys(form, path, Object.keys(FORM));
	check.text(form.key, `${path}.key`, MAX_NAME);
	checkInputs(check, form, `${path}.inputs`);
	checkReads(check, data, path);
	checkCommands(check, form.command, `${path}.command`);
	checkFiles(check, form.files, `${path}.files`);
	checkServices(check, form.services, `${path}.services`);
	await checkStages(check, data, `${path}.stages`, context);

	const paths = filesOf(form).map(({ path: file }) => file);
	const twice = paths.find((file, index) => file && paths.indexOf(file) !== index);

	if (twice) {
		check.add(path, `writes two files at ${twice}`);
	}
}
