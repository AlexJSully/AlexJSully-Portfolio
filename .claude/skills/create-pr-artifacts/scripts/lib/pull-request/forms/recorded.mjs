// The part of the architecture form that follows records through both commits, and its checks.
import { COMMAND_RULE, checkCommand, checkPlace, listOf } from './checker.mjs';
import { BLANK_FILE, BLANK_SERVICE, SERVICE_RULES, checkFiles, checkServices } from './situation.mjs';

/** The fewest and the most stages, and the most characters of a reason. */
const STAGES = { fewest: 2, most: 8 };
const MAX_SKIP = 200;

/** What a stage does to the data. */
const ROLES = ['source', 'transform', 'filter', 'check', 'join', 'store', 'sink'];

/** The id of a box that a line of the command can name. */
const STAGE_ID = /^[a-z][\w-]*$/i;

/** The blank form. */
const FORM = {
	input: '',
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
		`\`recorded\` of \`data\` sends several records through the changed code of both commits, and the page shows where each is altered, refused or lost. Write \`{"skip": "the reason"}\`, up to ${MAX_SKIP} characters, where no command can reach that code. \`stages\` are ${STAGES.fewest} to ${STAGES.most} boxes of the data diagram, in the order in which the data passes them. \`box\` is the id of one, \`role\` is one of ${ROLES.join(', ')}, and \`file\` and \`lines\` are where the head commit does it, or the base commit for a box that only \`before\` has.`,
		'Its `command` prints, for each stage, one line with the records that come out of it: `stage <box>: [{"id":"a1","total":10}]`. For records that a stage refuses it can add `refused <box>: {"a2":"no address"}`, with the reason that the code gives. `key` is the field that names a record through all stages, and is never altered. Usually it runs a small program in `files`, up to 3, that calls the project\'s own functions one after another. It runs on both commits, filters, alters and explains nothing itself, and leaves out the line of a box that a commit does not have.',
		'Its `input` says in up to 200 characters what the records are and that they are made up. Take 3 to 12: the shared `example`, those that the change treats differently, and at least one ordinary record that both commits treat alike.',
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
		}

		if (!ROLES.includes(stage.role)) {
			check.add(`${at}.role`, `must be one of ${ROLES.join(', ')}`);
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

/**
 * Checks how records are followed, which a change of the data needs, or a reason in its place.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {Record<string, any>} data The data of an architecture form.
 * @param {string} path The path of the records in it.
 * @param {import('./checker.mjs').Context & { changedData?: string[] }} context The pull request, with the data that the
 *     change names.
 */
export async function checkRecorded(check, data, path, context) {
	const { recorded: form } = data;
	const named = listOf(context.changedData);

	if (form === undefined) {
		if (named.length > 0) {
			check.add(
				path,
				`is missing: \`data\` in \`change\` names ${named.join(', ')}, so follow some records, or write {"skip": "the reason"}`,
			);
		}
	} else if (typeof form !== 'object' || form === null || Array.isArray(form)) {
		check.add(path, 'must be its form, or {"skip": "the reason"}');
	} else if ('skip' in form) {
		check.keys(form, path, ['skip']);
		check.text(form.skip, `${path}.skip`, MAX_SKIP);
	} else {
		check.keys(form, path, Object.keys(FORM));
		check.statement(form.input, `${path}.input`, 200, {
			beside: [{ form: { command: form.command, files: form.files } }],
		});
		check.text(form.key, `${path}.key`, 60);
		checkCommand(check, form.command, `${path}.command`);
		checkFiles(check, form.files, `${path}.files`);
		checkServices(check, form.services, `${path}.services`);
		await checkStages(check, data, `${path}.stages`, context);
	}
}
