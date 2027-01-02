// The form of a bug fix, which plays the fault on both commits, and its checks.
import { sharedStretch } from '../excerpts.mjs';
import { BLANK_DATA, DATA_RULE, checkFaultData } from './fault-data.mjs';
import {
	BLANK_FILE,
	BLANK_SERVICE,
	MAX_CASES,
	PLAY_RULES,
	SERVICE_RULES,
	checkCases,
	checkExplained,
	checkFiles,
	checkServices,
	coversOfCases,
} from './situation.mjs';

/** The most characters of the texts. */
const MAX_REPORTED = 300;
const MAX_REASON = 300;
const MAX_WHY = 200;

/** What can be expected, by the way in which a situation is played. */
const EXPECTED = {
	command: ['has', 'lacks', 'exit'],
	requests: ['has', 'lacks', 'status'],
	page: ['has', 'lacks', 'shows', 'hides'],
};

/** Checks what has to come out of a situation. */
function checkExpected(check, item, at) {
	const path = `${at}.expect`;
	const way = Object.keys(EXPECTED).find((name) => item[name] !== undefined);
	// Without a way to play it, that is the mistake to name, and any of these can be right.
	const allowed = EXPECTED[way] ?? [...new Set(Object.values(EXPECTED).flat())];
	const { expect } = item;

	check.keys(expect, path, [...allowed, 'why']);

	if (!expect || allowed.every((name) => expect[name] === undefined)) {
		check.add(path, `is missing: say what is right, by at least one of ${allowed.join(', ')}`);

		return;
	}

	const { why, ...right } = expect;

	check.statement(why, `${path}.why`, MAX_WHY, {
		beside: [{ name: 'What has to come out', form: right }],
		needsSource: true,
		about: item.title,
	});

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

/** Checks that the cause and the fix show the same stretch of a file, when both are at one place of it. */
function checkStretch(check, { cause, fix }, path, { files }) {
	const isRange = (lines) => Array.isArray(lines) && lines.length === 2 && lines.every((line) => line >= 1);

	if (cause?.file !== fix?.file || !isRange(cause?.lines) || !isRange(fix?.lines)) {
		return;
	}

	const stretch = sharedStretch(files, fix.file, cause.lines, fix.lines);
	const say = (lines) => `[${lines.join(', ')}]`;

	if (stretch && (say(stretch.base) !== say(cause.lines) || say(stretch.head) !== say(fix.lines))) {
		check.add(
			`${path}.fix.lines`,
			`starts or ends elsewhere than \`cause.lines\`, so a line that both commits have would look added or removed. Write ${say(stretch.base)} for \`cause\` and ${say(stretch.head)} for \`fix\`, or fewer lines that start and end at the same place`,
		);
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
		cases: [{ covers: [''], title: '', command: '', data: BLANK_DATA, expect: { has: '', lacks: '', why: '' } }],
	},
	rules: [
		`Bug fix: \`cases\` holds up to ${MAX_CASES} situations that played wrong before and play right now. Play what the person did who met the fault. \`expect\` says what is right, and \`build\` holds both commits to it: base has to fail it and head has to meet it, or the page is refused. \`has\` and \`lacks\` are texts of what comes out. A command can also have its \`exit\` code, requests the \`status\` of the last answer, and a page the selector that it \`shows\` or \`hides\`. Expect what a person would, such as the right total, never a word that only the new code prints.`,
		`\`why\` says in up to ${MAX_WHY} characters why that is right, with a source other than the changed code: a test, the docs, a specification or the issue. Add something close by that was right and has to stay so, with the reason as \`control\` in place of \`covers\`: both commits have to meet it.`,
		`\`title\` names the fault as the person who met it would, such as "Orders with a gift card were charged twice". \`reported\` says in up to ${MAX_REPORTED} characters who met it and when. \`cause\` is why it happened, with the lines of the base commit, and \`fix\` what these do now, with those of the head commit, each in up to ${MAX_REASON} characters. In one file, both start and end at the same place, or are apart from each other. \`guard\` is the test of the head commit that fails if the fault comes back, with what it checks. Write null when there is none. Leave out \`services\` when none takes part.`,
		DATA_RULE,
		...PLAY_RULES,
		...SERVICE_RULES,
	],
	/** Returns the behaviours it shows. */
	covers: coversOfCases,
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		check.keys(data, path, Object.keys(bugFix.form));
		check.prose(data.title, `${path}.title`, 90);
		check.statement(data.reported, `${path}.reported`, MAX_REPORTED);
		await checkExplained(check, data.cause, 'base', `${path}.cause`, context, MAX_REASON);
		await checkExplained(check, data.fix, 'head', `${path}.fix`, context, MAX_REASON);

		checkStretch(check, data, path, context);

		if (data.guard === undefined) {
			check.add(`${path}.guard`, 'is missing: name the test that fails if the fault comes back, or write null');
		} else if (data.guard !== null) {
			await checkExplained(check, data.guard, 'head', `${path}.guard`, context, MAX_REASON);
		}

		checkFiles(check, data.files, `${path}.files`);
		checkServices(check, data.services, `${path}.services`);
		checkCases(check, data, path, context, {
			fields: ['data', 'expect'],
			checkMore: (...given) => {
				checkExpected(...given);
				checkFaultData(...given, data);
			},
		});
	},
};
