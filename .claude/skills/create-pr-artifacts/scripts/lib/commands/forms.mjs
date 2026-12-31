// Prints the forms of the artifacts, once the data file says what the pull request changes.
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { nameLook } from '../builders/looks.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { readDataFile } from '../core/run-state.mjs';
import { OUTPUT_DIRS } from '../measure/measure-sizes.mjs';
import { findSceneMeans } from '../project/find-scene-means.mjs';
import { readSide, sideDir } from '../project/workspace.mjs';
import { NEEDS_CODE, settle } from '../pull-request/applicability.mjs';
import { findCallers } from '../pull-request/find-callers.mjs';
import { adviceFor } from '../pull-request/subjects.mjs';
import { blankForms, rulesFor, validateChange } from '../pull-request/validate-data.mjs';

/** How a demo shows an extension of VS Code in use, in the version of VS Code that runs in a browser. */
const WEB_EXTENSION = [
	'This extension runs in VS Code for the web, so a demo uses it there, live, in `ui` scenes at the path `/`. Give the demo "start":"npx --no -- vscode-test-web --browserType=none --quality=stable --port={port} --extensionDevelopmentPath=. demo/workspace", and put the workspace that it opens in `files`, such as `demo/workspace/example.json`. The first start downloads VS Code. When no `build` is known above, give the command that compiles the extension.',
	'A panel of the extension is in two frames: `iframe.webview >> frame >> iframe >> frame >> #its-selector`. Before you click an item of a menu, hover over it and wait 600 ms, because VS Code takes no click until then.',
];

/** Says that the screens of a mobile app cannot be shown, when nothing opens it in a browser. */
const MOBILE_ONLY =
	'This is a mobile app that nothing opens in a browser, so its screens cannot be filmed. When a demo would need them, skip it, and give this as the reason.';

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
				...(app.isWebExtension && verdicts.demo?.applies ? WEB_EXTENSION : []),
				...(app.kind === 'node' && !app.start && !app.isWebExtension && verdicts['visual-diff']?.applies
					? [
							'No command is known to serve a page. A visual diff or a `ui` demo needs `start` to serve one with {port} as its port, which can be a Storybook or the test harness of an extension or a component library.',
						]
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
				'`dir` is the folder every command runs in, unless `installDir` names another one for `install`. `start` is only for a project that serves a page, with {port} where its port goes, such as `serve --port {port}`. Leave out a command the project does not need. With none to give, leave out "app". Environment values must be fake.',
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

/**
 * Checks what the data file says about the change, and returns the forms to fill in from it.
 *
 * @param {Record<string, any>} run The run.
 * @returns {Promise<string>} Text for the model.
 * @throws {CliError} When there is no data file, or its `change` has mistakes, all of which are named.
 */
export async function forms(run) {
	const { file, data } = readDataFile(run);
	const problems = validateChange(data, run);

	if (problems.length > 0) {
		throw new CliError(`Fix these in ${file}, then run forms again:\n- ${problems.join('\n- ')}`, EXIT.invalidData);
	}

	const { about, usedBy, behaviours, example } = data.change;
	const verdicts = settle(run.verdicts, data.change);
	const applies = Object.keys(verdicts).filter((name) => verdicts[name].applies);
	const changesData = applies.includes('architecture') && data.change.data?.length > 0;
	const opensPages = changesData || applies.some((name) => NEEDS_CODE.includes(name));
	const runsCode = opensPages || applies.includes('contract');
	const hasPages = opensPages && Boolean(run.app?.start || verdicts['visual-diff']?.applies);
	const asked = applies.filter((name) => run.verdicts[name].asked);

	return [
		'Behaviours to show:',
		...behaviours.map(
			({ id, situation, before, after }) => `- ${id}: ${situation} Before: ${before} After: ${after}`,
		),
		`Seen by: ${usedBy}`,
		`Shared example: ${example}`,
		...adviceFor(about, applies),
		...describeLook(run),
		...(runsCode ? ['', ...describeApp(run)] : []),
		...(run.isMobileApp && !run.app?.start && applies.includes('demo') ? [MOBILE_ONLY] : []),
		...(hasPages ? await describeMeans(run) : []),
		...(applies.includes('contract') ? describeCallers(run, data.change) : []),
		'',
		`Now add these to ${file}, beside \`change\`:`,
		JSON.stringify(blankForms(applies, { hasPages, changesData })),
		'Write {"skip": "the reason"} in place of a form when these behaviours give that artifact nothing to show. The reason says why that is so for this change. How small the change is, or how few files it has, is never one.',
		...rulesFor(applies, { hasPages, changesData }),
		...(asked.length > 0
			? [
					`The user asked for ${asked.join(', ')}. Make each one, and skip it only when it truly cannot be made here.`,
				]
			: []),
	].join('\n');
}
