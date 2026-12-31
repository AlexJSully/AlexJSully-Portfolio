// The data file that a model fills in: its blank form, its rules, and the check that reports every mistake at once.
import { ASKED } from '../../render/page/origin.mjs';
import { privateValueProblems } from '../core/text/guard.mjs';
import { textsIn } from '../core/text/private-data.mjs';
import { openDocs } from '../project/docs.mjs';
import { architecture, dataFlow } from './forms/architecture.mjs';
import { bugFix } from './forms/bug-fix.mjs';
import { COVERS_RULE, behaviourIds, change } from './forms/change.mjs';
import { Checker, checkCommand, checkEnv, isInside, listOf } from './forms/checker.mjs';
import { numbersInCode } from './forms/claims.mjs';
import { codeTour } from './forms/code-tour.mjs';
import { contract } from './forms/contract.mjs';
import { demo } from './forms/demo.mjs';
import { network } from './forms/network.mjs';
import { performance } from './forms/performance.mjs';
import { filesOf } from './forms/recorded.mjs';
import { scene, setupOf, thingsOf } from './forms/scene.mjs';
import { sources } from './forms/sources.mjs';
import { terms } from './forms/terms.mjs';
import { visualDiff } from './forms/visual-diff.mjs';
import { prove } from './proofs/proofs.mjs';
import { checkSyntheticData, proveSynthetic } from './synthetic-data.mjs';

/** The name of a model, a tool or an effort level, which leaves no room for a sentence. */
export const MODEL_NAME = /^[\p{L}\d][\p{L}\d .:()/_-]{0,59}$/u;

/** What each artifact asks for. */
const FORMS = {
	'visual-diff': visualDiff,
	'code-tour': codeTour,
	architecture,
	contract,
	performance,
	network,
	'bug-fix': bugFix,
	demo,
};

/** The artifacts that can open a page, which the scene puts in one state. */
const OPENS_PAGES = ['visual-diff', 'performance', 'network', 'bug-fix', 'demo'];

/** Returns the files that a build adds to both commits, by the path of their list in the data. */
const filesIn = (data) =>
	Object.entries({
		'performance.files': data.performance?.files,
		'network.files': data.network?.files,
		'bug-fix.files': data['bug-fix']?.files,
		'contract.files': data.contract?.files,
		...Object.fromEntries(
			['inputs', 'reads', 'files'].map((list) => [
				`architecture.data.recorded.${list}`,
				filesOf({ [list]: data.architecture?.data?.recorded?.[list] }),
			]),
		),
	}).map(([path, files]) => [path, listOf(files)]);

/** The most characters of the reason for an artifact. */
const MAX_CHOSEN = 160;

/** What holds for every artifact. */
const SHARED_RULES = [
	COVERS_RULE,
	`\`chosen\` says in one sentence of up to ${MAX_CHOSEN} characters why this kind of artifact helps to review this change: what it shows that the list of changed files does not. The page shows it beside its name, and \`audit\` compares it with \`change\`, so take every fact in it from there. Write "${ASKED}" when the user asked for this artifact by name.`,
	...sources.rules,
	'Data that a page shows, or that is used to make it, is synthetic: records, answers of services, saved state, typed text, and the input of a demo or a measurement. Never use data of a real person, account, organization or system, from any source. Read the official specification, the schema and the tests until you know what a valid record needs and when the changed rule applies to it. Then write new records of that form with plainly fictional names, and reserved values such as `example.com` and 555-0100. When in doubt about a value, write a new one.',
	'The code, tests, docs and settings of the project may be shown as they are.',
	'What came out is never typed. A script runs the code of both commits and writes it down.',
	...terms.rules,
	'`madeWith` is printed at the end of every artifact, so that readers know what wrote it. `model` is the name and version of the AI model you are, and `tool` is the agent or editor you run in. Take both only from your instructions or your host, never from a guess or from these rules, and write "unknown" for a model that nothing names. `effort` is your thinking or reasoning effort. Leave out `tool` or `effort` when you do not know it. In Claude Code the script reads the effort itself, and that value replaces yours.',
	'No text states a measured value, because only a script puts a figure on a page. Never write a comparison such as "3 times faster" or "40% less". Name an amount, such as "150 ms" or "5 MB", only when the changed code sets it and the source of the sentence holds it.',
	'Unless a rule below says otherwise, a title has up to 90 characters, and a summary, detail or note up to 400.',
	'A `summary` begins with what someone who uses the project gets now, in their words, before it names any part inside the project.',
];

/** Names of the artifacts. */
export const ARTIFACTS = Object.keys(FORMS);

/**
 * Returns what the forms do not show, such as how much each may hold, for the artifacts that apply.
 *
 * @param {string[]} names Artifacts to include.
 * @param {{ hasPages?: boolean, changesData?: boolean }} [options] Whether the project serves pages that an artifact can
 *     open, and whether the change alters data, whose way the architecture then shows.
 * @returns {string[]} The rules, each once.
 */
export function rulesFor(names, { hasPages = false, changesData = false } = {}) {
	const shown = hasPages && names.some((name) => OPENS_PAGES.includes(name)) ? scene.rules : [];
	const rules = ARTIFACTS.filter((name) => names.includes(name)).flatMap((name) => [
		...FORMS[name].rules,
		...(name === 'architecture' && changesData ? dataFlow.rules : []),
	]);

	return [...new Set([...SHARED_RULES, ...shown, ...rules])];
}

/**
 * Returns the blank data file for the artifacts that apply.
 *
 * @param {string[]} names Artifacts to include.
 * @param {{ hasPages?: boolean, changesData?: boolean }} [options] Whether the project serves pages that an artifact can
 *     open, and whether the change alters data, whose way the architecture then shows.
 * @returns {Record<string, object>} The forms.
 */
export function blankForms(names, { hasPages = false, changesData = false } = {}) {
	const shown = hasPages && names.some((name) => OPENS_PAGES.includes(name)) ? { scene: scene.form } : {};
	const followed = {
		...architecture.form,
		walk: architecture.form.walk.map((step) => ({ ...step, dataStep: 1 })),
		data: dataFlow.form,
	};
	const forms = ARTIFACTS.filter((name) => names.includes(name)).map((name) => [
		name,
		{ chosen: '', ...(name === 'architecture' && changesData ? followed : FORMS[name].form) },
	]);

	return {
		madeWith: { model: '', tool: '', effort: '' },
		sources: sources.form,
		terms: terms.form,
		...shown,
		...Object.fromEntries(forms),
	};
}

/**
 * Returns the files that the data adds to both commits before they are built.
 *
 * @param {Record<string, any>} data The data file.
 * @returns {{ path: string, text: string }[]} The files, each once.
 */
export function addedFiles(data) {
	const files = filesIn(data).flatMap(([, listed]) => listed);

	return [...new Map(files.map((file) => [file?.path, file])).values()];
}

/** The part of the data file that comes before every artifact, and what it does not show. */
export const CHANGE = { form: { change: change.form }, rules: change.rules };

/**
 * Returns the behaviours of the change that an artifact shows.
 *
 * @param {string} name The artifact.
 * @param {any} form Its form, filled in without a mistake.
 * @returns {string[]} The ids, each once.
 */
export function coversOf(name, form) {
	return [...new Set(FORMS[name].covers(form))];
}

/** Checks which AI model filled in the data. */
function checkMadeWith(check, madeWith) {
	check.keys(madeWith, 'madeWith', ['model', 'tool', 'effort']);

	if (!MODEL_NAME.test(madeWith?.model ?? '')) {
		check.add('madeWith.model', 'needs the name of the AI model you are, or "unknown" when nothing says it');
	}

	for (const key of ['tool', 'effort']) {
		if (madeWith?.[key] && !MODEL_NAME.test(madeWith[key])) {
			check.add(`madeWith.${key}`, 'must be a name, or be left out');
		}
	}
}

/** Checks why an artifact was made, which rests on what the data says about the change. */
function checkChosen(check, chosen, name, { purpose, usedBy, behaviours }) {
	if (chosen !== ASKED) {
		check.statement(chosen, `${name}.chosen`, MAX_CHOSEN, {
			beside: [{ form: { purpose, usedBy, behaviours }, name: 'What the change does' }],
			about: `Why there is an artifact called ${name}`,
		});
	}
}

/** Checks a replacement for the detected way to run the application. */
function checkApp(check, app) {
	const fields = ['kind', 'dir', 'installDir', 'install', 'build', 'start', 'outputDir', 'path', 'env'];

	check.keys(app, 'app', fields);

	if (app.kind !== undefined && !['node', 'static'].includes(app.kind)) {
		check.add('app.kind', 'must be node for a project with commands, or static for plain files');
	}

	for (const field of ['dir', 'installDir', 'outputDir']) {
		if (app[field] && !isInside(app[field])) {
			check.add(`app.${field}`, 'must be a folder inside the repository');
		}
	}

	for (const field of ['install', 'build', 'start']) {
		if (app[field]) {
			checkCommand(check, app[field], `app.${field}`);
		}
	}

	checkEnv(check, app.env, 'app.env');
}

/** Adds a problem for each private value in a part of the data. */
function checkPrivate(check, data) {
	for (const problem of new Set(textsIn(data).flatMap(privateValueProblems))) {
		check.add('data', `${problem}; describe it without showing it`);
	}
}

/**
 * Checks what the data file says about the change, before any artifact is made from it.
 *
 * @param {any} data The parsed file.
 * @param {{ files: import('./github.mjs').ChangedFile[] }} context The changed files.
 * @returns {string[]} Every problem, each starting with the path of the value; empty when it is usable.
 */
export function validateChange(data, context) {
	const check = new Checker();

	change.check(check, data?.change, 'change', context);
	checkPrivate(check, data?.change);

	return check.problems;
}

/**
 * Checks the data file, and finds the proof of each text that a page states as a fact.
 *
 * @param {any} filledIn The parsed file.
 * @param {object} pullRequest
 * @param {string[]} pullRequest.applies Artifacts that need a form or a reason to skip.
 * @param {string[]} pullRequest.ruledOut Artifacts that the user does not want.
 * @param {Record<string, any>} pullRequest.pull The run, with what people wrote about the pull request and its files.
 * @param {import('../project/commits.mjs').Commits} pullRequest.commits The two commits.
 * @param {ReturnType<typeof openDocs>} [pullRequest.docs] Reads a page of documentation.
 * @returns {Promise<{ problems: string[], proofs: import('./proofs/proofs.mjs').Proofs | null }>} Every problem, each
 *     starting with the path of the value, and empty when the data is usable. The proofs are complete only then.
 */
export async function checkData(filledIn, { applies, ruledOut, pull, commits, docs = openDocs(pull) }) {
	const { files } = pull;
	const check = new Checker(numbersInCode(files));
	const context = { files, getFile: commits.getFile };

	if (!filledIn || typeof filledIn !== 'object' || Array.isArray(filledIn)) {
		return { problems: ['the file must hold one JSON object'], proofs: null };
	}

	// An artifact that is `null` is left out, as one without a key is.
	const data = Object.fromEntries(
		Object.entries(filledIn).filter(([name, form]) => form !== null || !ARTIFACTS.includes(name)),
	);

	check.keys(data, 'data', ['madeWith', 'app', 'look', 'change', 'sources', 'terms', 'scene', ...ARTIFACTS]);
	checkMadeWith(check, data.madeWith);
	change.check(check, data.change, 'change', context);

	const behaviours = behaviourIds(data.change);

	if (data.app) {
		checkApp(check, data.app);
	}

	if (data.look !== undefined) {
		check.keys(data.look, 'look', ['skip']);
		check.text(data.look?.skip, 'look.skip', 200);
	}

	if (data.sources !== undefined) {
		sources.check(check, data.sources, 'sources');
	}

	if (data.terms !== undefined) {
		terms.check(check, data.terms, 'terms');
	}

	if (data.scene) {
		await scene.check(check, data.scene, 'scene', context);
	}

	for (const name of ARTIFACTS) {
		const form = data[name];

		if (form && ruledOut.includes(name)) {
			check.add(name, 'was ruled out by the user; leave it out');
		} else if (!form) {
			if (applies.includes(name)) {
				check.add(name, 'is missing; fill in its form, or write {"skip": "the reason"}');
			}
		} else if (typeof form !== 'object' || Array.isArray(form)) {
			check.add(name, 'must be its form, or {"skip": "the reason"}');
		} else if ('skip' in form) {
			check.text(form.skip, `${name}.skip`, 200);
		} else {
			const { chosen, ...own } = form;

			checkChosen(check, chosen, name, data.change ?? {});
			await FORMS[name].check(check, own, name, {
				...context,
				behaviours,
				publicChanges: data.change?.publicChanges,
				things: thingsOf(data.scene),
				hasScene: Boolean(data.scene),
				setup: setupOf(data.scene),
			});
		}
	}

	const added = addedFiles(data);

	for (const [path, files] of filesIn(data)) {
		files.forEach((file, index) => {
			const kept = added.find((each) => each?.path === file?.path);

			if (kept && kept.text !== file.text) {
				check.add(`${path}[${index}]`, `"${file.path}" is also in another artifact, with another text`);
			}
		});
	}

	checkPrivate(check, data);

	await checkSyntheticData(check, data, commits);

	const proofs = await prove(check, data, { pull, files, commits, docs });
	const isUsable = check.problems.length === 0;

	return {
		problems: check.problems,
		proofs: { ...proofs, entries: isUsable ? [...proofs.entries, ...proveSynthetic(proofs.data)] : [] },
	};
}
