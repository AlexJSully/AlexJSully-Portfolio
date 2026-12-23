// Builds the demo: one video that shows how to use what the pull request changes, with the text beside it.
import { copyFileSync, existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { renderDemo } from '../../render/demo.mjs';
import { browserEnv } from '../browser/browser.mjs';
import { describeStep, describeStored } from '../browser/capture.mjs';
import { slideshowProblem } from '../browser/measure-motion.mjs';
import {
	MAX_SECONDS,
	MAX_VIDEO_BYTES,
	drawFrames,
	recordCommand,
	replayTimes,
	toPublishedVideo,
} from '../browser/record-demo.mjs';
import { REPLAY_MS, filmScenes } from '../browser/record-scenes.mjs';
import { makeVideo } from '../browser/stage.mjs';
import { CliError } from '../core/cli-error.mjs';
import { cleanOutput, privateValueProblems } from '../core/guard.mjs';
import {
	SIDES,
	appDir,
	isFileInside,
	isolatedEnv,
	mediaType,
	requireLocal,
	serveFolder,
	sideDir,
	withFiles,
} from '../project/workspace.mjs';

/** How many lines of a failed command's output an error repeats. */
const FAILURE_LINES = 8;

/** The most of a text file that a scene shows. */
const MAX_SHOWN_TEXT = 3000;

/** The fewest frames to review, of a whole demo and of each scene, where two can miss what happens between them. */
const FEWEST_FRAMES = 8;
const FEWEST_SCENE_FRAMES = 3;

/** Share of the size limit that a video made again aims for, because an encoder only comes close to its bit rate. */
const FITTING_SHARE = 0.85;

/** Size of a filmed page when two stand side by side. */
const PANE = { width: 960, height: 640 };

const PAGE_FILE = /^\.html?$/i;
const PICTURE_FILE = /^\.(?:png|jpe?g|gif|webp|avif|svg)$/i;

const code = (text) => `\`${text.replaceAll('`', "'")}\``;

/** Runs a command of the demo in the application's folder of one commit. The files it makes are removed later. */
async function runCommand({ run, urlOf }, { command }, side, removeLater) {
	const line = command.includes('{url}') ? command.replaceAll('{url}', await urlOf(side)) : command;

	requireLocal(line, run.dir, side, run.app.dir);

	return removeLater(() =>
		recordCommand(line, {
			cwd: appDir(run, side),
			env: { ...isolatedEnv(run.dir, run.app.env), ...browserEnv() },
			runDir: run.dir,
		}),
	);
}

/** Says how commands were recorded, and what the video leaves out of their output. */
function describeCommands(recordings) {
	const hidden = [...new Set(recordings.flatMap(({ redacted }) => redacted))];
	const shortened = recordings.filter(({ pieces }) => replayTimes(pieces, REPLAY_MS).shortened);

	return [
		...(recordings.length > 0
			? ['Every command ran for this video, which replays the output it printed, one line after another.']
			: []),
		...shortened.map(
			({ command, ms }) =>
				`${code(command)} took ${Math.round(ms / 1000)} seconds, and the video shortens the wait.`,
		),
		...(hidden.length > 0 ? [`Hidden from the output: ${hidden.join(', ')}.`] : []),
	];
}

/** Says how pages were recorded. */
function describePages(steps, { emails, answers }) {
	const stored = describeStored(steps);

	return [
		'The clicks and typing are automated, in a headless browser, against a local copy of the code. The pointer is drawn where each one happened.',
		...answers.map((answer) => `${answer}.`),
		...(emails > 0 ? ['Email addresses are covered with dots.'] : []),
		...(stored ? [stored] : []),
	];
}

/** Returns what happens on a page, step by step. */
function describeSteps(steps) {
	return steps.filter(({ action }) => !['store', 'wait'].includes(action)).map((step) => code(describeStep(step)));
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

/** Prepares a file that a command of the demo made. A link to a file outside the commit is not followed. */
async function openFile({ run }, { title, file, steps = [] }, { madeBefore, sites, recordings }) {
	const root = realpathSync(sideDir(run.dir, 'head'));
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
	}

	if (PICTURE_FILE.test(type)) {
		return { kind: 'picture', title, data: `data:${mediaType(path)};base64,${bytes.toString('base64')}` };
	}

	if (isPage) {
		const site = await serveFolder(dirname(path));

		sites.push(site);

		return { kind: 'page', title, url: `${site.url}/${encodeURIComponent(basename(path))}`, steps };
	}

	if (text.includes('\0')) {
		throw new CliError(`${code(file)} is not a web page, a picture or text`);
	}

	const folders = { [dirname(path)]: '.', [run.dir]: '~' };
	const shown = cleanOutput(text, folders).text;

	return {
		kind: 'lines',
		title,
		text: shown.length > MAX_SHOWN_TEXT ? `${shown.slice(0, MAX_SHOWN_TEXT)}\n...` : shown,
	};
}

/** Returns when each file that a scene opens was last changed. */
function changeTimes(run, scenes) {
	const files = scenes.filter(({ kind }) => kind === 'file').map(({ file }) => file);
	const pathOf = (file) => join(appDir(run, 'head'), file);

	return new Map(
		files.filter((file) => existsSync(pathOf(file))).map((file) => [file, statSync(pathOf(file)).mtimeMs]),
	);
}

/** Throws when nothing in the demo worked, because a refusal shows nobody how to use the change. */
function requireWork(scenes, recordings) {
	if (scenes.every(({ kind }) => !['ui', 'file'].includes(kind)) && recordings.every(({ status }) => status !== 0)) {
		const codes = recordings.map(({ command, status }) => `${code(command)} exited with code ${status}`);

		throw new CliError(
			`no command of the demo succeeded: ${codes.join(', ')}. Show the change doing its work, with made-up input where it needs some`,
		);
	}
}

/** Runs every command first, in order, then films all scenes. */
function filmInOrder(live, { scenes, files = [] }) {
	return withFiles(live.run, ['head'], files, (removeLater) => filmHead(live, scenes, removeLater));
}

/** Does the work of {@link filmInOrder}, once the data's files are there. */
async function filmHead(live, scenes, removeLater) {
	const { run, urlOf } = live;
	const madeBefore = changeTimes(run, scenes);
	const sites = [];
	const recordings = [];
	const ready = [];
	const shown = [];

	try {
		for (const scene of scenes) {
			const { kind, title, steps = [] } = scene;

			if (kind === 'text') {
				ready.push(scene);
				shown.push(`${title}: the card shows ${code(scene.text)}.`);
			} else if (kind === 'cli') {
				const recording = await runCommand(live, scene, 'head', removeLater);

				recordings.push(recording);
				ready.push({ kind, title, recording });
				shown.push(`${title}: ${code(recording.command)} exits with code ${recording.status}.`);
			} else {
				const opened =
					kind === 'ui'
						? { ...scene, kind: 'page', url: `${await urlOf('head')}${scene.path}` }
						: await openFile(live, scene, { madeBefore, sites, recordings });
				const what = kind === 'ui' ? `the page ${code(scene.path)}` : code(scene.file);

				ready.push(opened);
				shown.push(`${title}: ${[`opens ${what}`, ...describeSteps(steps)].join(', then ')}.`);
			}
		}

		requireWork(scenes, recordings);

		const { clips, ...found } = await filmScenes(live.browser, ready);
		const pageSteps = ready.filter(({ kind }) => kind === 'page').map(({ steps }) => steps);

		return {
			clips: clips.map((clip) => [clip]),
			compared: false,
			steps: shown,
			notes: [
				...describeCommands(recordings),
				...(pageSteps.length > 0 ? describePages(pageSteps.flat(), found) : []),
			],
		};
	} finally {
		await Promise.all(sites.map(({ stop }) => stop()));
	}
}

/** Films a page on both commits, or on head alone when base cannot do a step. */
async function comparePages(live, data) {
	const { browser, urlOf } = live;
	const [scene] = data.scenes;
	const filmSide = async (side) =>
		filmScenes(browser, [{ ...scene, kind: 'page', url: `${await urlOf(side)}${scene.path}` }], PANE);
	const [base, head] = await withFiles(live.run, SIDES, data.files ?? [], () =>
		Promise.allSettled(SIDES.map(filmSide)),
	);

	if (head.status === 'rejected') {
		throw head.reason;
	}

	if (base.status === 'rejected') {
		if (!base.reason.step) {
			throw base.reason;
		}

		const alone = await filmInOrder(live, data);

		return {
			...alone,
			notes: [
				...alone.notes,
				`The code before the pull request is not shown, because it could not do ${code(base.reason.step)}.`,
			],
		};
	}

	return {
		clips: [[...base.value.clips, ...head.value.clips]],
		compared: true,
		steps: describeSteps(scene.steps),
		notes: describePages(scene.steps, {
			emails: head.value.emails + base.value.emails,
			answers: SIDES.flatMap((side, index) =>
				[base, head][index].value.answers.map((answer) => `On ${side}, ${answer}`),
			),
		}),
	};
}

/** Runs a command on both commits and films what each printed. */
async function compareCommands(live, { title, scenes, files = [] }) {
	const { run, browser } = live;
	const recordings = [];

	for (const side of SIDES) {
		recordings.push(
			await withFiles(run, [side], files, (removeLater) => runCommand(live, scenes[0], side, removeLater)),
		);
	}

	const [base, head] = recordings;

	requireWork(scenes, [head]);

	const filmed = await Promise.all(
		recordings.map((recording) => filmScenes(browser, [{ kind: 'cli', title, recording }], PANE)),
	);

	return {
		clips: [filmed.flatMap(({ clips }) => clips)],
		compared: true,
		steps: [`${code(scenes[0].command)} exits with code ${base.status} before and ${head.status} after.`],
		notes: describeCommands(recordings),
	};
}

/** Throws when a video is too long, or when it is a slideshow. */
function requireDemo({ seconds, ends, stillness, unused }) {
	const lengths = ends.map((end, index) => Math.round(end - (ends[index - 1] ?? 0))).join(', ');

	if (seconds > MAX_SECONDS) {
		throw new CliError(
			`the demo is longer than ${MAX_SECONDS} seconds; its scenes take ${lengths} seconds. Use fewer scenes or steps`,
		);
	}

	// Cutting a pause short hides a still page from the measurement below.
	if (unused.length > 0) {
		throw new CliError(
			`nothing on the page changes in ${unused.map((title) => `"${title}"`).join(', ')}. Add steps there that use the page and change what it shows, or remove the scene`,
		);
	}

	const problem = slideshowProblem(stillness);

	if (problem) {
		throw new CliError(`${problem}. Its scenes take ${lengths} seconds`);
	}
}

/**
 * Returns when the frames to review are, with as many from each scene.
 *
 * @param {number[]} ends Second at which each scene ends.
 * @returns {number[]} Seconds, in order.
 */
export function frameTimes(ends) {
	const perScene = Math.max(FEWEST_SCENE_FRAMES, Math.ceil(FEWEST_FRAMES / ends.length));

	return ends.flatMap((end, index) => {
		const start = ends[index - 1] ?? 0;

		return Array.from({ length: perScene }, (_, part) => start + ((part + 0.9) / perScene) * (end - start));
	});
}

/**
 * One scene of a demo, as the data file describes it.
 *
 * @typedef {object} DemoScene
 * @property {'text' | 'cli' | 'ui' | 'file'} kind A card, a command, a page of the application, or a file that a command made.
 * @property {string} title What it shows.
 * @property {string} [text] What the card says to type.
 * @property {string} [note] Where to type it.
 * @property {string} [command] The command, where `{url}` is the address of the application.
 * @property {string} [path] Address of the page.
 * @property {string} [file] The file, inside the application's folder.
 * @property {import('../browser/capture.mjs').Step[]} [steps] What happens on the page.
 */

/**
 * Builds the demo.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ title: string, summary: string, scenes: DemoScene[], files?: { path: string, text: string }[], compare?: boolean }} data
 *     What to show, the files that only the demo needs, and whether base plays beside head.
 * @returns {Promise<{ markdown: string, video: string, review: string, note: string | null, motion: string }>} The text,
 *     the video's path, a picture of its frames for a person to review, why it is not an MP4, and how much of it moves.
 */
export async function buildDemo(live, data) {
	const recording = join(live.run.dir, 'media', 'demo.webm');
	const comparison = data.scenes[0].kind === 'ui' ? comparePages : compareCommands;
	const record = data.compare ? comparison : filmInOrder;
	const { clips, compared, steps, notes } = await record(live, data);
	const made = await makeVideo(live.browser, clips);
	const { seconds, ends, cut, stillness } = made;

	requireDemo(made);
	writeFileSync(recording, made.webm);

	const out = join(live.run.dir, 'out');
	const review = join(live.run.dir, 'review', 'demo.jpg');
	const shrink = async () => {
		const bitrate = Math.floor((FITTING_SHARE * MAX_VIDEO_BYTES * 8) / seconds);

		writeFileSync(recording, (await makeVideo(live.browser, clips, bitrate)).webm);
	};
	const { file, note } = await toPublishedVideo(recording, out, shrink);
	const name = note ? 'demo.webm' : 'demo.mp4';
	const video = join(out, name);

	writeFileSync(review, await drawFrames(live.browser, recording, frameTimes(ends)));

	if (file !== video) {
		copyFileSync(file, video);
	}

	if (cut) {
		notes.push('Pauses in which nothing moved are shortened.');
	}

	notes.push(
		`The video is ${Math.round(seconds)} seconds long, silent, and ${Math.ceil(statSync(video).size / 1000)} kB.`,
	);

	const markdown = renderDemo(live.run, {
		title: data.title,
		summary: data.summary,
		compared,
		steps,
		notes,
		files: data.files ?? [],
		video: name,
	});

	const motion = `${Math.round(seconds)} s long, something on the page changes in ${Math.round(100 * (1 - stillness.share))}% of it, longest pause ${(stillness.longest / 1000).toFixed(1)} s`;

	return { markdown, video, review, note, motion };
}
