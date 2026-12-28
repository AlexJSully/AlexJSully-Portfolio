// Prints the forms of the artifacts, once the data file says what the pull request changes.
import { posix } from 'node:path';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { readDataFile } from '../core/run-state.mjs';
import { OUTPUT_DIRS } from '../measure/measure-sizes.mjs';
import { NEEDS_CODE } from '../pull-request/applicability.mjs';
import { blankForms, rulesFor, validateChange } from '../pull-request/validate-data.mjs';

/** How a demo shows an extension of VS Code in use, in the version of VS Code that runs in a browser. */
const WEB_EXTENSION = [
	'This extension runs in VS Code for the web, so a demo uses it there, live, in `ui` scenes at the path `/`. Give the demo "start":"npx --no -- vscode-test-web --browserType=none --quality=stable --port={port} --extensionDevelopmentPath=. demo/workspace", and put the workspace that it opens in `files`, such as `demo/workspace/example.json`. The first start downloads VS Code. When no `build` is known above, give the command that compiles the extension.',
	'A panel of the extension is in two frames: `iframe.webview >> frame >> iframe >> frame >> #its-selector`. Before you click an item of a menu, hover over it and wait 600 ms, because VS Code takes no click until then.',
];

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

/**
 * Checks what the data file says about the change, and returns the forms to fill in from it.
 *
 * @param {Record<string, any>} run The run.
 * @returns {string} Text for the model.
 * @throws {CliError} When there is no data file, or its `change` has mistakes, all of which are named.
 */
export function forms(run) {
	const { file, data } = readDataFile(run);
	const problems = validateChange(data, run);

	if (problems.length > 0) {
		throw new CliError(`Fix these in ${file}, then run forms again:\n- ${problems.join('\n- ')}`, EXIT.invalidData);
	}

	const { usedBy, behaviours, example } = data.change;
	const applies = Object.keys(run.verdicts).filter((name) => run.verdicts[name].applies);
	const asked = applies.filter((name) => run.verdicts[name].asked);

	return [
		'Behaviours to show:',
		...behaviours.map(
			({ id, situation, before, after }) => `- ${id}: ${situation} Before: ${before} After: ${after}`,
		),
		`Seen by: ${usedBy}`,
		`Shared example: ${example}`,
		...(applies.some((name) => NEEDS_CODE.includes(name)) ? ['', ...describeApp(run)] : []),
		'',
		`Now add these to ${file}, beside \`change\`:`,
		JSON.stringify(blankForms(applies)),
		'Write {"skip": "the reason"} in place of a form when these behaviours give that artifact nothing to show. The reason says why that is so for this change. How small the change is, or how few files it has, is never one.',
		...rulesFor(applies),
		...(asked.length > 0
			? [
					`The user asked for ${asked.join(', ')}. Make each one, and skip it only when it truly cannot be made here.`,
				]
			: []),
	].join('\n');
}
