// Gets the scenes of a demo ready on one commit: runs its commands, and opens the files that they made.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { browserEnv } from '../browser/browser.mjs';
import { recordCommand } from '../browser/record-demo.mjs';
import { nameThings } from '../browser/scene-setup.mjs';
import { CliError } from '../core/cli-error.mjs';
import { insideThis } from '../core/processes/heavy-work.mjs';
import { code } from '../core/text/code-span.mjs';
import { cleanOutput, privateValueProblems } from '../core/text/guard.mjs';
import { withoutMarkers } from '../core/text/markers.mjs';
import { limitsOf, requireNoLimit } from '../project/confine.mjs';
import {
	appDir,
	isFileInside,
	isolatedEnv,
	mediaType,
	requireLocal,
	serveFolder,
	sideDir,
} from '../project/workspace.mjs';
import { findUnseen, givenPathsIn } from '../pull-request/forms/seen-input.mjs';
import { personalIn, requireSynthetic } from '../pull-request/synthetic-data.mjs';
import { readInput } from './read-input.mjs';

/** How many lines of a failed command's output an error repeats. */
const FAILURE_LINES = 8;

/** The most of a text file that a scene shows. */
const MAX_SHOWN_TEXT = 3000;

const PAGE_FILE = /^\.html?$/i;
const PICTURE_FILE = /^\.(?:png|jpe?g|gif|webp|avif|svg)$/i;

/**
 * Runs a command of the demo in the application's folder of one commit.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ command: string }} scene The scene, in whose command `{url}` is the address of the application.
 * @param {string} side `base` or `head`.
 * @param {<R>(act: () => Promise<R>, side: string) => Promise<R>} removeLater Does the work, and undoes at the end what it
 *     does to the files of the commit.
 * @returns {Promise<import('../browser/record-demo.mjs').TerminalRecording>} What it printed.
 */
async function runCommand({ run, urlOf }, { command }, side, removeLater) {
	const line = command.includes('{url}') ? command.replaceAll('{url}', await urlOf(side)) : command;

	requireLocal(line, run.dir, side, run.app.dir);

	const recording = await removeLater(
		() =>
			recordCommand(line, {
				cwd: appDir(run, side),
				env: { ...isolatedEnv(run.dir, run.app.env), ...browserEnv(), ...insideThis() },
				limits: limitsOf(run),
				runDir: run.dir,
			}),
		side,
	);

	requireNoLimit(
		`${code(command)} of the demo`,
		{ status: recording.status, printed: recording.pieces.map(({ text }) => text).join('') },
		run,
	);

	return recording;
}

/** Says which commands failed, with the end of what each printed. */
function describeFailures(recordings) {
	return recordings
		.filter(({ status }) => status !== 0)
		.map(({ command, status, pieces }) => {
			const printed = pieces
				.map(({ text }) => text)
				.join('')
				.trim()
				.split('\n')
				.slice(-FAILURE_LINES)
				.join('\n');

			return `. ${code(command)} exited with code ${status}${printed && ` and printed:\n${printed}`}`;
		})
		.join('');
}

/** Runs the commands that get a demo ready, which no viewer sees. The error of the first that fails `isPreparation`. */
async function runOffCamera(live, commands, side, removeLater) {
	for (const command of commands) {
		const recording = await runCommand(live, { command }, side, removeLater);

		if (recording.status !== 0) {
			const advice =
				side === 'base'
					? '. Both commits have to be able to run it, so use a command that both have, or add what base lacks in `files`'
					: '';

			throw Object.assign(
				new CliError(
					`the demo could not be prepared on the ${side} commit${describeFailures([recording])}${advice}`,
				),
				{ isPreparation: true },
			);
		}
	}
}

/** Runs what gets a demo ready, and throws when a command on camera then reads what this made and no scene showed. */
async function prepareOffCamera(live, commands, scenes, side, removeLater) {
	const holdsAny = (path) => {
		const place = join(appDir(live.run, side), path);

		return existsSync(place) && !(statSync(place).isDirectory() && readdirSync(place).length === 0);
	};
	const given = scenes.flatMap(({ kind, command }) => (kind === 'cli' ? givenPathsIn(command) : []));
	const before = new Set(given.filter(holdsAny));

	await runOffCamera(live, commands, side, removeLater);

	for (const [index, { title }] of scenes.entries()) {
		const unseen = findUnseen(scenes, index, (path) => !before.has(path) && holdsAny(path));

		if (unseen) {
			throw new CliError(
				`scene ${index + 1} ("${title}") reads ${code(unseen)}, which a command in \`prepare\` made off camera, so no viewer knows what it is. Show it in an \`input\` scene before the command, or run the command that makes it on camera`,
			);
		}
	}
}

/** Prepares a file that a command of the demo made. A link to a file outside the commit is not followed. */
async function openFile({ run, commits }, { title, file, steps = [] }, side, { madeBefore, sites, recordings }) {
	const root = realpathSync(sideDir(run.dir, side));
	const path = join(root, run.app.dir, file);

	if (!isFileInside(root, path)) {
		throw new CliError(
			`no command of the demo made ${code(file)} in the application's folder${describeFailures(recordings)}`,
		);
	}

	if (statSync(path).mtimeMs === madeBefore.get(file)) {
		throw new CliError(`${code(file)} was there before the demo, so no command of the demo made it`);
	}

	const type = extname(path);
	const bytes = readFileSync(path);
	const text = bytes.toString('utf8');
	const isPage = PAGE_FILE.test(type);

	if (isPage || /^\.svg$/i.test(type)) {
		// The recorder covers email addresses in a page. Any other private value would show.
		const problems = privateValueProblems(text).filter((problem) => !(isPage && problem.includes('email')));

		if (problems.length > 0) {
			throw new CliError(`${code(file)} ${problems.join(', and ')}`);
		}

		if (!isPage) {
			// The numbers of a path can look like an address, so only the words of the picture are read.
			await requireSynthetic(commits, personalIn(text.replace(/<[^>]*>/g, '\n')), code(file));
		}
	}

	if (PICTURE_FILE.test(type)) {
		return { kind: 'picture', title, data: `data:${mediaType(path)};base64,${bytes.toString('base64')}` };
	}

	if (isPage) {
		const site = await serveFolder(dirname(path));

		sites.push(site);

		return { kind: 'page', title, url: `${site.url}/${encodeURIComponent(basename(path))}`, steps, isResult: true };
	}

	if (text.includes('\0')) {
		throw new CliError(`${code(file)} is not a web page, a picture or text`);
	}

	const folders = { [dirname(path)]: '.', [run.dir]: '~' };
	const shown = cleanOutput(text, folders, run.app.env ?? {}).text;

	return {
		kind: 'lines',
		title,
		text: shown.length > MAX_SHOWN_TEXT ? `${shown.slice(0, MAX_SHOWN_TEXT)}\n...` : shown,
	};
}

/** Reads the input that a scene shows. Without it, base would answer otherwise for want of input, and not of the change. */
async function showInput({ run }, scene, side) {
	try {
		return { kind: 'input', title: scene.title, ...(await readInput(run, scene, side)) };
	} catch (error) {
		if (side !== 'base' || !(error instanceof CliError)) {
			throw error;
		}

		throw Object.assign(
			new CliError(
				`${error.message}. Both commits have to get the same input, so give the demo its own copy in \`files\`, in a folder that neither commit has`,
			),
			{ isPreparation: true },
		);
	}
}

/** Returns when each file that a scene opens was last changed. */
function changeTimes(run, scenes, side) {
	const files = scenes.filter(({ kind }) => kind === 'file').map(({ file }) => file);
	const pathOf = (file) => join(appDir(run, side), file);

	return new Map(
		files.filter((file) => existsSync(pathOf(file))).map((file) => [file, statSync(pathOf(file)).mtimeMs]),
	);
}

/**
 * Prepares a demo off camera on one commit, runs the commands of its scenes in order, and opens what each scene shows.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {import('./film-demo.mjs').DemoScene[]} scenes The scenes.
 * @param {string} side `base` or `head`.
 * @param {object} options
 * @param {<R>(act: () => Promise<R>, side: string) => Promise<R>} options.removeLater Does some work, and undoes at the end
 *     what it does to the files of a commit.
 * @param {Parameters<typeof import('./live.mjs').stopSites>[0]} options.sites Receives each server that is started, for the caller to stop.
 * @param {string[]} [options.offCamera] Commands to run before the first scene.
 * @param {(error: CliError) => import('../browser/record-scenes.mjs').Scene | { kind: 'unable', reason: string }} [options.orElse]
 *     Returns what stands for a file that this commit cannot show. Without it, the first such file ends the work.
 * @returns {Promise<((import('../browser/record-scenes.mjs').Scene & { made?: string[] }) | { kind: 'unable', reason: string })[]>}
 *     One per scene. A command has the files of later scenes that it `made` or changed.
 */
export async function prepareScenes(live, scenes, side, { removeLater, sites, offCamera = [], orElse }) {
	await prepareOffCamera(live, offCamera, scenes, side, removeLater);

	const madeBefore = changeTimes(live.run, scenes, side);
	const recordings = [];
	const ready = [];
	const prepare = async (scene) => {
		const { kind, title } = scene;

		if (kind === 'cli') {
			const earlier = changeTimes(live.run, scenes, side);
			const recording = await runCommand(live, scene, side, removeLater);
			const changed = [...changeTimes(live.run, scenes, side)].filter(([file, at]) => at !== earlier.get(file));

			recordings.push(recording);

			return { kind, title, recording, made: changed.map(([file]) => file) };
		}

		if (kind === 'input') {
			return showInput(live, scene, side);
		}

		if (kind === 'ui') {
			const { scene: setup } = live.run;

			return {
				...scene,
				kind: 'page',
				steps: nameThings(scene.steps, setup?.things),
				...(setup && { setup: { ...setup, side } }),
				url: `${await live.urlOf(side)}${scene.path}`,
				usesServiceWorkers: Boolean(live.usesServiceWorkers),
			};
		}

		return kind === 'file' ? openFile(live, scene, side, { madeBefore, sites, recordings }) : scene;
	};

	for (const scene of scenes) {
		try {
			const shown = await prepare(scene);

			ready.push(scene.shows ? { ...shown, change: withoutMarkers(scene.shows.change) } : shown);
		} catch (error) {
			if (!orElse || scene.kind !== 'file' || !(error instanceof CliError)) {
				throw error;
			}

			ready.push(orElse(error));
		}
	}

	return ready;
}
