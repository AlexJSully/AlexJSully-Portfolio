// Prints the forms of the artifacts, once the data file says what the pull request changes.
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { nameLook } from '../builders/looks.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { DATA, readDataFile } from '../core/data-file.mjs';
import { MAX_OUTPUT } from '../core/output.mjs';
import { OUTPUT_DIRS } from '../measure/measure-sizes.mjs';
import { findSceneMeans } from '../project/find-scene-means.mjs';
import { readSide, sideDir } from '../project/workspace.mjs';
import { NEEDS_CODE, settle } from '../pull-request/applicability.mjs';
import { findCallers } from '../pull-request/find-callers.mjs';
import { listProblems } from '../pull-request/forms/list-problems.mjs';
import { adviceFor } from '../pull-request/subjects.mjs';
import {
	ANSWERS,
	ARTIFACTS,
	DATA_PART,
	PARTS,
	SHARED,
	canOpenPage,
	formOf,
	validateChange,
} from '../pull-request/validate-data.mjs';

/** How a demo shows an extension of VS Code in use, in the version of VS Code that runs in a browser. */
const WEB_EXTENSION = [
	'This extension runs in VS Code for the web, so a demo uses it there, live, in `ui` scenes at the path `/`. Give the demo "start":"npx --no -- vscode-test-web --browserType=none --quality=stable --port={port} --extensionDevelopmentPath=. demo/workspace", and put the workspace that it opens in `files`, such as `demo/workspace/example.json`. The first start downloads VS Code. When no `build` is known above, give the command that compiles the extension.',
	'A panel of the extension is in two frames: `iframe.webview >> frame >> iframe >> frame >> #its-selector`. Before you click an item of a menu, hover over it and wait 600 ms, because VS Code takes no click until then.',
];

/** Says how a page can be served, so that nobody writes a server for one. */
const SERVING =
	'A page that is plain files needs no command: "serve":"dist" serves that folder on both commits, or `dir` itself on a commit without it, so never write a server. Add "singlePage":true when the first page answers every address, as in a single-page application. Otherwise give `start`, the command that serves it, with {port} where its port goes, such as `serve --port {port}`, a Storybook, or the test harness of an extension or a component library.';

/** Says that the screens of a mobile app cannot be shown, when nothing opens it in a browser. */
const MOBILE_ONLY =
	'This is a mobile app that nothing opens in a browser, so its screens cannot be filmed. When a demo would need them, skip it, and give this as the reason.';

/** Where the parts go that are neither an artifact nor stand in the data file under their own name. */
const PLACES = {
	services: 'Add this to the form of the artifact, or to `recorded` of the data of an architecture, as `services`:',
	[DATA_PART]: 'Put this in place of `data` in the file of the architecture:',
};

/** The room for the line that says how to print more forms. */
const NEXT = 600;

/** Says how the application will run, or shows the form to fill in for a project that is not recognized. */
function describeApp({ app, project, verdicts }) {
	return app
		? [
				`Application: ${JSON.stringify(app)}`,
				'To replace a wrong value above, add "app" to the data with only that field, such as "app":{"build":"..."}. It holds for both commits. Environment values must be fake.',
				...(app.kind === 'node' && !app.outputDir
					? [
							`Built files are looked for in ${OUTPUT_DIRS.map((folder) => `\`${folder}\``).join(', ')}, in that order. Give \`outputDir\` when they are in another folder of \`dir\`.`,
						]
					: []),
				...(app.kind === 'node' && !app.start && !app.isWebExtension && verdicts['visual-diff']?.applies
					? [`No command is known to serve a page, which a visual diff or a \`ui\` demo needs. ${SERVING}`]
					: []),
				...(app.refused
					? [
							`\`${app.refused}\` never runs, because its script in package.json acts outside this computer. Give a command that only builds as "app":{"build":"..."}, if there is one.`,
						]
					: []),
				...(app.unproven
					? [
							`\`${app.unproven}\` never runs, because nothing in package.json shows that it serves a page, and a tool started that way acts for real. If you have read that it only serves a page, give it as "app":{"start":"..."}.`,
						]
					: []),
			]
		: [
				'Application: not recognized. Add "app" to the data with the commands from the project\'s own documentation, whatever its language:',
				`"app":{"dir":"${project?.dir ?? ''}","install":"","build":"","start":"${project ? '' : 'serve --port {port}'}","path":"/","env":{}}`,
				...(project
					? [`Most of the changed files belong to the project of ${posix.join(project.dir, project.file)}.`]
					: []),
				'`dir` is the folder every command runs in, unless `installDir` names another one for `install`. `start` and `serve` are only for a project that has a page. Leave out a command the project does not need. With none to give, leave out "app". Environment values must be fake.',
				SERVING,
			];
}

/** Says which design the pages take, so that a wrong one can be turned off. */
function describeLook({ looks }) {
	const look = looks?.change ?? looks?.app;

	return look
		? [`Look of the pages: ${nameLook(look)}. If that is the wrong design, add "look":{"skip":"the reason"}.`]
		: [];
}

/** The longest to wait for the code of a run that is still being downloaded, and how long before looking again. */
const DOWNLOAD_LIMIT_MS = 30_000;
const LOOK_MS = 250;

/** Says what the project has for the scene of its pages, once its code is there. */
async function describeMeans({ dir, files }) {
	const isThere = () => existsSync(join(dir, 'head.downloaded'));
	const deadline = Date.now() + DOWNLOAD_LIMIT_MS;

	while (!isThere() && readSide(dir, 'head')?.state === 'working' && Date.now() < deadline) {
		await sleep(LOOK_MS);
	}

	const changed = files.toSorted((one, other) => other.additions - one.additions).map(({ path }) => path);
	const means = isThere() ? findSceneMeans(sideDir(dir, 'head'), changed) : [];

	return means.length > 0 ? ['', `What the project has for a \`scene\`, in ${sideDir(dir, 'head')}:`, ...means] : [];
}

/** Shows where the pull request had to change its own uses of what others use, which the contract starts from. */
function describeCallers({ files }, { publicChanges }) {
	const uses = findCallers(files, publicChanges ?? []);

	return uses.length > 0
		? ['', 'Where the pull request changes its own uses. Take `calls` in the contract from these:', ...uses]
		: [];
}

/** Returns what one form needs that depends on this pull request. */
async function describeOwn(name, run, { about, publicChanges }) {
	switch (name) {
		case 'scene':
			return describeMeans(run);
		case 'contract':
			return describeCallers(run, { publicChanges });
		case 'demo':
			return run.app?.isWebExtension ? WEB_EXTENSION : [];
		default:
			return ARTIFACTS.includes(name) ? adviceFor(about, [name]) : [];
	}
}

/** Returns one form, its rules, and its example. */
async function printForm(name, run, change) {
	const { form, rules, example } = formOf(name);
	const own = await describeOwn(name, run, change);
	const place = ARTIFACTS.includes(name)
		? `Write this into ${join(run.dir, 'data', `${name}.json`)}:`
		: (PLACES[name] ?? `Add this to ${join(run.dir, DATA)}, as \`${name}\`:`);

	return [
		`## ${name}`,
		place,
		JSON.stringify(form),
		...rules,
		...own,
		...(example
			? [
					`An example, for a made-up change of a shop. Take its form and none of its words: ${JSON.stringify(example)}`,
				]
			: []),
	].join('\n');
}

/** Prints the named forms, as many as one output holds, and says how to print the rest. */
async function printForms(names, run, change) {
	const printed = [];
	let size = 0;

	for (const name of names) {
		const text = await printForm(name, run, change);

		size += Buffer.byteLength(text) + 2;

		if (printed.length > 0 && size > MAX_OUTPUT - NEXT) {
			return [
				...printed,
				`Fill these in first. Then print the rest: forms --run "${run.dir}" --only ${names.slice(printed.length).join(',')}`,
			].join('\n\n');
		}

		printed.push(text);
	}

	return printed.join('\n\n');
}

/** Returns the names to print, and refuses one that this run has no use for. */
function readNames(only, applies) {
	const names = only.split(',').map((name) => name.trim());
	const known = PARTS.filter((name) => !ARTIFACTS.includes(name) || applies.includes(name));
	const unknown = names.filter((name) => !known.includes(name));

	if (unknown.length > 0) {
		throw new CliError(`No form to print for ${unknown.join(', ')}. There are: ${known.join(', ')}.`, EXIT.usage);
	}

	return names;
}

/**
 * Checks what the data says about the change, and returns what every artifact needs and which forms to print one by one, or
 * the forms that are named.
 *
 * @param {Record<string, any>} run The run.
 * @param {{ only?: string }} [options] The forms to print, joined by commas.
 * @returns {Promise<string>} Text for the model.
 * @throws {CliError} When there is no data file, its `change` has mistakes, all of which are named, or a form has no use here.
 */
export async function forms(run, { only } = {}) {
	if (only === 'change') {
		return printForm('change', run, {});
	}

	const { place, data } = readDataFile(run);
	const problems = validateChange(data, run);

	if (problems.length > 0) {
		throw new CliError(`Fix these in ${place}, then run forms again:\n${listProblems(problems)}`, EXIT.invalidData);
	}

	const { usedBy, behaviours, example } = data.change;
	const verdicts = settle(run.verdicts, data.change, run.measuredCalls);
	const applies = Object.keys(verdicts).filter((name) => verdicts[name].applies);

	if (only) {
		return printForms(readNames(only, applies), run, data.change);
	}

	const changesData = applies.includes('architecture') && data.change.data?.length > 0;
	const opensPages = changesData || applies.some((name) => NEEDS_CODE.includes(name));
	const runsCode = opensPages || applies.includes('contract');
	const hasPages = applies.some(canOpenPage) && Boolean(run.app?.start || verdicts['visual-diff']?.applies);
	const asked = applies.filter((name) => run.verdicts[name].asked);
	const print = (name) => `forms --run "${run.dir}" --only ${name}`;

	return [
		'Behaviours to show:',
		...behaviours.map(
			({ id, situation, before, after }) => `- ${id}: ${situation} Before: ${before} After: ${after}`,
		),
		`Seen by: ${usedBy}`,
		`Shared example: ${example}`,
		...describeLook(run),
		...(runsCode ? ['', ...describeApp(run)] : []),
		...(run.isMobileApp && !run.app?.start && applies.includes('demo') ? [MOBILE_ONLY] : []),
		'',
		`Every artifact needs these in ${join(run.dir, DATA)}, beside \`change\`:`,
		JSON.stringify(SHARED.form),
		...SHARED.rules,
		`\`terms\` explains technical words to a reader who writes no code. When a text needs one: ${print('terms')}`,
		...(hasPages
			? [
					`\`scene\` puts a page into the same state on both commits, for a map, a canvas, or a state that is random or saved. When a page needs it: ${print('scene')}`,
				]
			: []),
		'',
		`Then make each artifact below, one after another. Print its form, and write its file in ${join(run.dir, 'data')} before you print the next. The file can also hold \`sources\` and \`terms\` that only it needs:`,
		...applies.map((name) => `- ${name}: ${ANSWERS[name]} ${print(name)}`),
		...(changesData
			? [`- ${DATA_PART}, right after architecture, because the change alters data: ${print(DATA_PART)}`]
			: []),
		'A file holds {"skip": "the reason"} when these behaviours give that artifact nothing to show. "Could apply" is a guess from file names. The reason says why that is so for this change. How small the change is, or how few files it has, is never one.',
		...(asked.length > 0
			? [
					`The user asked for ${asked.join(', ')}. Make each one, and skip it only when it truly cannot be made here.`,
				]
			: []),
		`When every file is there: build --run "${run.dir}"`,
	].join('\n');
}
