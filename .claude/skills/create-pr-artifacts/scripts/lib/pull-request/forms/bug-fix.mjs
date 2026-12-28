// The form of a bug fix, which plays the fault on both commits, and its checks.
import { listOf } from './checker.mjs';
import {
	BLANK_FILE,
	BLANK_SERVICE,
	PLAY_RULES,
	SERVICE_RULES,
	checkExplained,
	checkFiles,
	checkServices,
	checkSituation,
} from './situation.mjs';

/** The most situations, and the most characters of the texts. */
const MAX_CASES = 3;
const MAX_REPORTED = 300;
const MAX_REASON = 300;

/** What can be expected, by the way in which a situation is played. */
const EXPECTED = {
	command: ['has', 'lacks', 'exit'],
	requests: ['has', 'lacks', 'status'],
	page: ['has', 'lacks', 'shows', 'hides'],
};

/** Checks what has to come out. */
function checkExpected(check, item, path) {
	const way = Object.keys(EXPECTED).find((name) => item[name] !== undefined);
	const allowed = EXPECTED[way] ?? [];
	const { expect } = item;

	check.keys(expect, path, allowed);

	if (!expect || allowed.every((name) => expect[name] === undefined)) {
		check.add(path, `is missing: say what is right, by at least one of ${allowed.join(', ')}`);

		return;
	}

	for (const name of ['has', 'lacks', 'shows', 'hides']) {
		if (expect[name] !== undefined) {
			check.text(expect[name], `${path}.${name}`, 200);
		}
	}

	for (const name of ['exit', 'status']) {
		if (expect[name] !== undefined && !Number.isInteger(expect[name])) {
			check.add(`${path}.${name}`, 'must be a whole number');
		}
	}
}

/** What to fill in, what the form does not show, and how it is checked. */
export const bugFix = {
	form: {
		title: '',
		reported: '',
		cause: { text: '', file: '', lines: [1, 1] },
		fix: { text: '', file: '', lines: [1, 1] },
		guard: { text: '', file: '', lines: [1, 1] },
		files: [BLANK_FILE],
		services: [BLANK_SERVICE],
		cases: [{ covers: [''], title: '', command: '', expect: { has: '', lacks: '' } }],
	},
	rules: [
		`Bug fix: \`cases\` holds up to ${MAX_CASES} situations that played wrong before and play right now. \`expect\` says what is right, and \`build\` holds both commits to it: base has to fail it and head has to meet it, or the page is refused. \`has\` and \`lacks\` are texts of what comes out. A command can also have its \`exit\` code, requests the \`status\` of the last answer, and a page the selectors that it \`shows\` and \`hides\`. Expect what a person would, such as the right total, never a word that only the new code prints. Add something close by that was right and has to stay so, with the reason as \`control\` in place of \`covers\`: both commits have to meet it.`,
		`\`title\` names the fault as the person who met it would, such as "Orders with a gift card were charged twice". \`reported\` says in up to ${MAX_REPORTED} characters who met it and when. \`cause\` is why it happened, with the lines of the base commit, and \`fix\` what these do now, with those of the head commit, each in up to ${MAX_REASON} characters. \`guard\` is the test of the head commit that fails if the fault comes back, with what it checks. Write null when there is none. Leave out \`services\` when none takes part.`,
		...PLAY_RULES,
		...SERVICE_RULES,
	],
	/** Returns the behaviours it shows. */
	covers: ({ cases }) => cases.flatMap(({ covers }) => covers ?? []),
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		check.keys(data, path, Object.keys(bugFix.form));
		check.text(data.title, `${path}.title`, 90);
		check.text(data.reported, `${path}.reported`, MAX_REPORTED);
		await checkExplained(check, data.cause, 'base', `${path}.cause`, context, MAX_REASON);
		await checkExplained(check, data.fix, 'head', `${path}.fix`, context, MAX_REASON);

		if (data.guard === undefined) {
			check.add(`${path}.guard`, 'is missing: name the test that fails if the fault comes back, or write null');
		} else if (data.guard !== null) {
			await checkExplained(check, data.guard, 'head', `${path}.guard`, context, MAX_REASON);
		}

		checkFiles(check, data.files, `${path}.files`);
		checkServices(check, data.services, `${path}.services`);
		check.list(data.cases, `${path}.cases`, 1, MAX_CASES).forEach((item, index) => {
			const at = `${path}.cases[${index}]`;

			checkSituation(check, item, at, context, { services: data.services, fields: ['expect'] });
			checkExpected(check, item, `${at}.expect`);
		});

		if (listOf(data.cases).length > 0 && data.cases.every((item) => item?.covers === undefined)) {
			check.add(`${path}.cases`, 'show no behaviour of `change`; one of them needs `covers`');
		}
	},
};
