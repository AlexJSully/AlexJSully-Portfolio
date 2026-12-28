// The form of the way that data takes through the changed code, and its checks.
import { checkCovers } from './change.mjs';
import { COMMAND_RULE, checkCommand, checkPlace, listOf } from './checker.mjs';
import { BLANK_FILE, BLANK_SERVICE, SERVICE_RULES, checkFiles, checkServices } from './situation.mjs';

/** The fewest and the most stages, and the most characters of the texts. */
const STAGES = { fewest: 2, most: 8 };
const MAX_LABEL = 40;
const MAX_NOTE = 140;

/** What a stage does to the data. */
export const ROLES = ['source', 'transform', 'filter', 'check', 'join', 'store', 'sink'];

/** Commits on which a stage can be. */
const COMMITS = ['base', 'head'];

/** The name of a stage in a line that the command prints. */
const STAGE_ID = /^[a-z][\w-]{0,19}$/i;

/** What to fill in, what the form does not show, and how it is checked. */
export const dataFlow = {
	form: {
		covers: [''],
		title: '',
		summary: '',
		input: '',
		files: [BLANK_FILE],
		services: [BLANK_SERVICE],
		command: 'node demo/run.mjs',
		key: 'id',
		stages: [{ id: '', role: 'source', label: '', note: '', file: '', lines: [1, 1] }],
	},
	rules: [
		`Data flow: \`stages\` are the ${STAGES.fewest} to ${STAGES.most} places that the data passes, in order, from where it comes in to where it ends. \`role\` is one of ${ROLES.join(', ')}. \`label\` has up to ${MAX_LABEL} characters, and \`note\` says in up to ${MAX_NOTE} what the stage does to a record. \`file\` and \`lines\` are where the head commit does it. A stage that only one commit has gets \`"only":"base"\` or \`"only":"head"\`, and the lines are then of that commit.`,
		'`command` prints, for each stage, one line with the records that come out of it: `stage <id>: [{"id":"a1","total":10}]`. For records that a stage refuses it can add `refused <id>: {"a2":"no address"}`, with the reason that the code gives. `key` is the field that names a record through all stages, and is never altered. Usually it runs a small program in `files`, up to 3, that calls the project\'s own functions one after another. It runs on both commits, filters, alters and explains nothing itself, and leaves out the line of a stage that a commit does not have.',
		'`input` says in up to 200 characters what the records are and that they are made up. Take 3 to 12: the shared `example`, those that the change treats differently, and at least one ordinary record that both commits treat alike. `title` names what happens to the data, and `summary` says what is different now, for whom, without a count, because the page counts.',
		'Keep the `data` diagram of the architecture, if any, to the fields and the form of the data.',
		COMMAND_RULE,
		...SERVICE_RULES,
	],
	/** Returns the behaviours it shows. */
	covers: ({ covers }) => covers,
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		const ids = listOf(data.stages).map((stage) => stage?.id);

		check.keys(data, path, Object.keys(dataFlow.form));
		checkCovers(check, data.covers, `${path}.covers`, context);
		check.text(data.title, `${path}.title`, 90);
		check.text(data.summary, `${path}.summary`, 300);
		check.text(data.input, `${path}.input`, 200);
		check.text(data.key, `${path}.key`, 60);
		checkCommand(check, data.command, `${path}.command`);
		checkFiles(check, data.files, `${path}.files`);
		checkServices(check, data.services, `${path}.services`);

		const stages = check.list(data.stages, `${path}.stages`, STAGES.fewest, STAGES.most);

		for (const [index, stage] of stages.entries()) {
			const at = `${path}.stages[${index}]`;

			check.keys(stage, at, [...Object.keys(dataFlow.form.stages[0]), 'only']);
			check.text(stage.label, `${at}.label`, MAX_LABEL);
			check.text(stage.note, `${at}.note`, MAX_NOTE);

			if (!STAGE_ID.test(stage.id ?? '')) {
				check.add(`${at}.id`, 'must be a short name of letters, digits and dashes');
			} else if (ids.indexOf(stage.id) !== index) {
				check.add(`${at}.id`, `"${stage.id}" is used twice`);
			}

			if (!ROLES.includes(stage.role)) {
				check.add(`${at}.role`, `must be one of ${ROLES.join(', ')}`);
			}

			if (stage.only !== undefined && !COMMITS.includes(stage.only)) {
				check.add(`${at}.only`, 'must be base or head; leave it out for a stage that both have');
			}

			await checkPlace(
				check,
				{ ...stage, side: stage.only === 'base' ? 'base' : 'head' },
				{ file: `${at}.file`, lines: `${at}.lines`, removed: 'add `"only":"base"` for a stage that is gone' },
				context,
			);
		}
	},
};
