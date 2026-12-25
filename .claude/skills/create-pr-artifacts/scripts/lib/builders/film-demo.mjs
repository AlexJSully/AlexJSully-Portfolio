// Films a demo: its scenes in order with the pull request applied, or one scene on both commits, and says what it did.
import { describeStep, describeStored } from '../browser/capture.mjs';
import { replayTimes } from '../browser/record-demo.mjs';
import { REPLAY_MS, filmScenes } from '../browser/record-scenes.mjs';
import { CliError } from '../core/cli-error.mjs';
import { SIDES, withFiles } from '../project/workspace.mjs';
import { stopSites, withOwn } from './live.mjs';
import { code, prepareScenes } from './prepare-scenes.mjs';
import { prepareBase, proveScenes } from './prove-scenes.mjs';

/**
 * One scene of a demo, as the data file describes it.
 *
 * @typedef {object} DemoScene
 * @property {'text' | 'cli' | 'ui' | 'file'} kind A card, a command, a page of the application, or a file that a command made.
 * @property {string} title What it shows.
 * @property {string} [text] What the card says to type.
 * @property {string} [note] Where to type it.
 * @property {string} [command] The command, where `{url}` is the address of the application.
 * @property {string} [calls] The function that the command calls, when it holds code.
 * @property {string} [path] Address of the page.
 * @property {string} [file] The file, inside the application's folder.
 * @property {import('../browser/capture.mjs').Step[]} [steps] What happens on the page.
 * @property {{ change: string, files: string[] }} [shows] The part of the change it shows, and the changed files behind it.
 * @property {string} [sameBefore] Why a still picture or an output cannot show that change.
 */

/**
 * A demo, as the data file describes it.
 *
 * @typedef {object} DemoData
 * @property {DemoScene[]} scenes The scenes.
 * @property {boolean} [compare] Whether base plays beside head.
 * @property {{ path: string, text: string }[]} [files] Files that only the demo needs.
 * @property {string[]} [prepare] Commands that run off camera before the first scene.
 * @property {Record<string, string>} [env] Made-up values that hold only for the demo.
 * @property {string} [start] What serves its pages, when that is not what serves the application.
 */

/** Size of a filmed page when two stand side by side. */
const PANE = { width: 960, height: 640 };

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

/** Throws when nothing in the demo worked, because a refusal shows nobody how to use the change. */
function requireWork(scenes, recordings) {
	if (scenes.every(({ kind }) => !['ui', 'file'].includes(kind)) && recordings.every(({ status }) => status !== 0)) {
		const codes = recordings.map(({ command, status }) => `${code(command)} exited with code ${status}`);

		throw new CliError(
			`no command of the demo succeeded: ${codes.join(', ')}. Show the change doing its work, with made-up input where it needs some`,
		);
	}
}

/** Returns what the text says of a scene, once it is ready. */
function describeScene({ kind, title, text, path, file, steps = [] }, { recording }) {
	if (kind === 'text') {
		return `${title}: the card shows ${code(text)}.`;
	}

	if (kind === 'cli') {
		return `${title}: ${code(recording.command)} exits with code ${recording.status}.`;
	}

	const what = kind === 'ui' ? `the page ${code(path)}` : code(file);

	return `${title}: ${[`opens ${what}`, ...describeSteps(steps)].join(', then ')}.`;
}

/**
 * Does some work with the application as the demo needs it and with the data's files, on both commits when base was
 * built. The servers that it starts stop before the files are removed.
 */
function withScenes(live, data, work) {
	const { files = [], prepare: offCamera = [] } = data;
	const sides = SIDES.filter((side) => !live.failureOf(side));

	return withFiles(live.run, sides, files, async (removeLater, reset) => {
		const sites = [];

		try {
			return await work(withOwn(live, data, sites), { removeLater, reset, sites, offCamera });
		} finally {
			await stopSites(sites);
		}
	});
}

/**
 * Runs every command on head first, in order, then films all scenes, and then compares them with base. The film comes
 * first, so that a server which remembers what a page sent has not seen it before.
 */
function filmInOrder(shared, data) {
	const { scenes } = data;

	return withScenes(shared, data, async (live, options) => {
		const ready = await prepareScenes(live, scenes, 'head', options);
		const recordings = ready.flatMap(({ recording }) => recording ?? []);

		requireWork(scenes, recordings);

		const { clips, ...found } = await filmScenes(live.browser, ready);
		const pageSteps = ready.filter(({ kind }) => kind === 'page').map(({ steps }) => steps);

		return {
			clips: clips.map((clip) => [clip]),
			compared: false,
			steps: scenes.map((scene, index) => describeScene(scene, ready[index])),
			notes: [
				...describeCommands(recordings),
				...(pageSteps.length > 0 ? describePages(pageSteps.flat(), found) : []),
			],
			proof: await proveScenes(live, scenes, { head: ready, wasFilmed: true }, options),
		};
	});
}

/** Films a page on both commits, or on head alone when base cannot do a step. */
async function comparePages(shared, data) {
	const { scenes } = data;
	const { impossible, ...compared } = await withScenes(shared, data, async (live, options) => {
		const film = async (prepared, ready) => ({ prepared, ...(await filmScenes(live.browser, ready, PANE)) });
		const [base, head] = await Promise.allSettled([
			prepareBase(live, scenes, options).then((prepared) => film(prepared, prepared.ready)),
			prepareScenes(live, scenes, 'head', options).then((ready) => film(ready, ready)),
		]);

		if (head.status === 'rejected') {
			throw head.reason;
		}

		if (base.status === 'rejected') {
			if (!base.reason.step) {
				throw base.reason;
			}

			return { impossible: base.reason.step };
		}

		const filmed = [base.value, head.value];
		const ready = { base: base.value.prepared, head: head.value.prepared };

		return {
			clips: [filmed.flatMap(({ clips }) => clips)],
			compared: true,
			proof: await proveScenes(live, scenes, ready, options, PANE),
			steps: describeSteps(scenes[0].steps),
			notes: describePages(scenes[0].steps, {
				emails: base.value.emails + head.value.emails,
				answers: SIDES.flatMap((side, index) => filmed[index].answers.map((answer) => `On ${side}, ${answer}`)),
			}),
		};
	});

	if (!impossible) {
		return compared;
	}

	const alone = await filmInOrder(shared, data);

	return {
		...alone,
		notes: [
			...alone.notes,
			`The code before the pull request is not shown, because it could not do ${code(impossible)}.`,
		],
	};
}

/** Runs a command on both commits and films what each printed. */
function compareCommands(shared, data) {
	const { scenes } = data;

	return withScenes(shared, data, async (live, options) => {
		const prepared = await prepareBase(live, scenes, options);
		const sides = [prepared.ready, await prepareScenes(live, scenes, 'head', options)];
		const recordings = sides.map(([{ recording }]) => recording);
		const [base, head] = recordings;

		requireWork(scenes, [head]);

		const proof = await proveScenes(live, scenes, { base: prepared, head: sides[1] }, options);
		const filmed = await Promise.all(sides.map((ready) => filmScenes(live.browser, ready, PANE)));

		return {
			clips: [filmed.flatMap(({ clips }) => clips)],
			compared: true,
			steps: [`${code(scenes[0].command)} exits with code ${base.status} before and ${head.status} after.`],
			notes: describeCommands(recordings),
			proof,
		};
	});
}

/**
 * A filmed demo.
 *
 * @typedef {object} FilmedDemo
 * @property {import('../browser/record-scenes.mjs').Clip[][]} clips The clips, in order, with those that play side by side
 *     together.
 * @property {boolean} compared Whether base plays beside head.
 * @property {string[]} steps What happens in it.
 * @property {string[]} notes How it was made.
 * @property {import('./prove-scenes.mjs').Proof} proof Where each scene differs from base.
 */

/**
 * Films a demo.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {DemoData} data The demo.
 * @returns {Promise<FilmedDemo>} The demo.
 * @throws {CliError} When a scene cannot be shown, or shows nothing that the pull request changes.
 */
export function filmDemo(live, data) {
	if (!data.compare) {
		return filmInOrder(live, data);
	}

	return data.scenes[0].kind === 'ui' ? comparePages(live, data) : compareCommands(live, data);
}
