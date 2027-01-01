// The form that says what a pull request changes, which every artifact is made from, and its checks.
import { SCREEN_RULE, checkScreen } from '../screen.mjs';
import { SUBJECTS, checkSubjects } from '../subjects.mjs';
import { listOf } from './checker.mjs';

/** The most of each thing that the form holds. */
const MAX_BEHAVIOURS = 5;
const MAX_FILES = 8;
const MAX_ID = 40;
const MAX_SITUATION = 200;
const MAX_RESULT = 200;
const MAX_TEXT = 300;
const MAX_NAMED = 20;
const MAX_NAME = 120;

/** The most characters of the reason why something is shown that shows no behaviour. */
export const MAX_CONTROL = 200;

/** What an artifact says about the behaviours it shows. Printed with the forms of the artifacts. */
export const COVERS_RULE =
	"`covers` names, by `id`, the behaviours of `change` that are shown there. Build that place from the behaviour's `situation`, and use the `example` of `change` wherever it fits, so that a reader meets the same case in every artifact. `build` says which behaviours nothing shows.";

/**
 * Returns a text without the differences that no reader sees.
 *
 * @param {unknown} text The text.
 * @returns {string} The text to compare.
 */
export const plain = (text) => String(text).trim().replace(/\s+/g, ' ').toLowerCase();

/** What to fill in, what the form does not show, and how it is checked. */
export const change = {
	form: {
		about: [''],
		purpose: '',
		usedBy: '',
		behaviours: [{ id: '', situation: '', before: '', after: '', files: [''] }],
		example: '',
		publicChanges: [''],
		calls: [''],
		data: [''],
		fixes: '',
	},
	rules: [
		`\`about\` is one or two of ${SUBJECTS.join(', ')}. It says what the change is about, not what the project is: a repair of the text in a game's shop is \`interface\`.`,
		`\`purpose\` says why the pull request exists: what was wrong or missing, and for whom. \`usedBy\` says who meets the change and through what, such as a visitor on a page, a developer who runs a command, or a program that calls a function. Each has up to ${MAX_TEXT} characters.`,
		`\`behaviours\` holds 1 to ${MAX_BEHAVIOURS}. Each is one concrete \`situation\`, such as a certain input, setting or action, in which the result differs: \`before\` and \`after\` say what comes out, in up to ${MAX_RESULT} characters each. For a speed-up they say what is done less often, and for code that only moves, which part does the work. Name a situation precisely enough to set it up: "an archive with a drafts folder beside package", never "various archives". \`id\` is a short name, and \`files\` holds up to ${MAX_FILES} changed files that make the difference.`,
		`\`example\` is one synthetic case, in up to ${MAX_TEXT} characters, that shows as many of the behaviours as one case can. The artifacts share it.`,
		'`publicChanges` names, as the code spells them, what others outside this project already call, type, set or read and the change removes, renames or alters: a function of a library, an endpoint, a command, an option, a setting, a field of a file. Add what is new only when they now have to give it. Leave out what goes on working as before for everyone who uses it today, because that asks nothing of them. Write [] when there is none, as for a page or a game.',
		'`calls` names each service or address whose HTTP calls change: whether, how often, in which order, or how many at once they are made, what is sent, whether the caller pauses before it tries again, or what follows a failure. `data` names the data that the change reads, alters, filters, checks, joins, stores or sends in another way. `fixes` says in one sentence what went wrong before, when the change repairs that. Each decides whether its artifact is offered, so write [] or "" where nothing of the kind changes.',
		SCREEN_RULE,
		'Take all of it from the diff, and use the description, the commits, the issues, the documentation and the tests to understand the diff. Where they disagree, the diff is right.',
	],
	/** Checks the filled-in form. */
	check(check, data, path, { files }) {
		if (!data || typeof data !== 'object' || Array.isArray(data)) {
			check.add(path, 'is missing; say first what the pull request changes, in the form that `collect` printed');

			return;
		}

		check.keys(data, path, [...Object.keys(change.form), 'screen']);
		['purpose', 'usedBy', 'example'].forEach((field) => check.text(data[field], `${path}.${field}`, MAX_TEXT));
		checkSubjects(check, data.about, `${path}.about`);
		checkScreen(check, data.screen, `${path}.screen`);

		for (const field of ['publicChanges', 'calls', 'data']) {
			check
				.list(data[field], `${path}.${field}`, 0, MAX_NAMED)
				.forEach((name, index) => check.text(name, `${path}.${field}[${index}]`, MAX_NAME));
		}

		// The contract looks for these names in the code, where a sentence never stands.
		listOf(data.publicChanges).forEach((name, index) => {
			if (typeof name === 'string' && name.includes('`')) {
				check.add(
					`${path}.publicChanges[${index}]`,
					'must be only the name as the code spells it, without backticks or a sentence around it, such as npm run eject',
				);
			}
		});

		if (data.fixes !== '') {
			check.text(data.fixes, `${path}.fixes`, MAX_TEXT);
		}

		const ids = behaviourIds(data);

		check.list(data.behaviours, `${path}.behaviours`, 1, MAX_BEHAVIOURS).forEach((behaviour, index) => {
			const at = `${path}.behaviours[${index}]`;
			const { id, situation, before, after } = behaviour;

			check.keys(behaviour, at, Object.keys(change.form.behaviours[0]));
			check.text(situation, `${at}.situation`, MAX_SITUATION);

			if (check.text(id, `${at}.id`, MAX_ID) && ids.indexOf(id) !== index) {
				check.add(`${at}.id`, `"${id}" is used twice`);
			}

			const isTold = [
				check.text(before, `${at}.before`, MAX_RESULT),
				check.text(after, `${at}.after`, MAX_RESULT),
			].every(Boolean);

			if (isTold && plain(before) === plain(after)) {
				check.add(
					`${at}.after`,
					'says the same as `before`: name what comes out differently, or what is done less often',
				);
			}

			check.list(behaviour.files, `${at}.files`, 1, MAX_FILES).forEach((file, place) => {
				if (!files.some((changed) => changed.path === file)) {
					check.add(
						`${at}.files[${place}]`,
						`${JSON.stringify(file)} is not a file that the pull request changes`,
					);
				}
			});
		});
	},
};

/**
 * Returns the names of the behaviours that a change has.
 *
 * @param {any} data The change, as the data file describes it.
 * @returns {unknown[]} The ids, in order.
 */
export function behaviourIds(data) {
	return listOf(data?.behaviours).map((behaviour) => behaviour?.id);
}

/**
 * Checks which behaviours a part of an artifact shows, or why it shows none.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ covers?: unknown, control?: unknown }} part The part.
 * @param {string} path Its path in the data.
 * @param {{ behaviours: unknown[] }} context The ids that the change has.
 * @param {string} kind What the part is, such as `a measurement`.
 */
export function checkScope(check, { covers, control, ...part }, path, context, kind) {
	if (control === undefined) {
		checkCovers(check, covers, `${path}.covers`, context);
	} else if (covers !== undefined) {
		check.add(`${path}.control`, `is for ${kind} that shows no behaviour; leave out \`covers\` or \`control\``);
	} else {
		check.statement(control, `${path}.control`, MAX_CONTROL, {
			beside: [{ form: part }],
			about: part.title ?? part.name,
		});
	}
}

/**
 * Checks which behaviours a part of an artifact shows.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {unknown} covers The ids.
 * @param {string} path Their path in the data.
 * @param {{ behaviours: unknown[] }} context The ids that the change has.
 */
export function checkCovers(check, covers, path, { behaviours }) {
	if (covers === undefined) {
		check.add(path, 'is missing: name the behaviours of `change` that this shows, by their `id`');

		return;
	}

	check.list(covers, path, 1, MAX_BEHAVIOURS).forEach((id, index) => {
		if (!behaviours.includes(id)) {
			check.add(
				`${path}[${index}]`,
				`${JSON.stringify(id)} is not the id of a behaviour in \`change\`; the ids are ${behaviours.join(', ')}`,
			);
		}
	});
}
