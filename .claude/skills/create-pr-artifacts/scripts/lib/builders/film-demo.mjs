// Films a demo: its scenes in order with the pull request applied, or one scene on both commits, and says what it did.
import { VIEWPORTS, describeStored, nameSize } from '../browser/capture.mjs';
import { FILMED, PANE, filmScenes, replayOf } from '../browser/record-scenes.mjs';
import { sayStep } from '../browser/say-step.mjs';
import { describeSetup } from '../browser/scene-setup.mjs';
import { CliError } from '../core/cli-error.mjs';
import { code } from '../core/text/code-span.mjs';
import { SIDES, withFiles } from '../project/workspace.mjs';
import { isElsewhere, otherScreen } from '../pull-request/screen.mjs';
import { requireSynthetic } from '../pull-request/synthetic-data.mjs';
import { stopSites, withOwn } from './live.mjs';
import { prepareScenes } from './prepare-scenes.mjs';
import { prepareBase, proveScenes } from './prove-scenes.mjs';

/**
 * One scene of a demo, as the data file describes it.
 *
 * @typedef {object} DemoScene
 * @property {'text' | 'input' | 'cli' | 'ui' | 'file'} kind A card, a folder or archive of input, a command, a page of the
 *     application, or a file that a command made.
 * @property {string} title What it shows.
 * @property {string} [text] What the card says to type.
 * @property {string} [note] Where to type it.
 * @property {string} [command] The command, where `{url}` is the address of the application.
 * @property {string} [calls] The function that the command calls, when it holds code.
 * @property {string} [callsIn] The project's file that holds that function, when it is not a changed one.
 * @property {string} [path] Address of the page, or path of the input inside the application's folder.
 * @property {{ file: string, look: string }[]} [open] Files of the input to open, each with text from the line that matters.
 * @property {string} [file] The file, inside the application's folder.
 * @property {'desktop' | 'phone'} [size] The screen that a page is shown on, when it is not that of the pull request.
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
 * @property {Record<string, string>} [env] Synthetic values that hold only for the demo.
 * @property {string} [start] What serves its pages, when that is not what serves the application.
 */

/** Size of the page that fills the video before a comparison, in the shape of its window. */
const WIDE = { width: 2420, height: 800 };

/** Says how the commands of scenes were recorded, and what the video leaves out of their output. */
function describeCommands(ready) {
	const commands = ready.filter(({ recording }) => recording);
	const hidden = [...new Set(commands.flatMap(({ recording }) => recording.redacted))];
	const shortened = commands.filter((scene) => replayOf(scene).shortened).map(({ recording }) => recording);

	return [
		...(commands.length > 0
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
function describePages(steps, { emails, answers }, { screen, scene }) {
	const stored = describeStored(steps);

	return [
		`The ${screen.show === 'phone' ? 'touches' : 'clicks'} and typing are automated, in a headless browser, against a local copy of the code. The ${screen.show === 'phone' ? 'fingertip' : 'pointer'} is drawn where each one happened.`,
		...(scene ? [describeSetup(scene)] : []),
		...answers.map((answer) => `${answer}.`),
		...(emails > 0 ? ['Email addresses are covered with dots.'] : []),
		...(stored ? [stored] : []),
	];
}

/** Says how large the application's pages are, and why one is on another screen than the rest. */
function describeScreens(scenes, screen, size) {
	const pages = scenes.filter(({ kind }) => kind === 'ui');
	const sizes = pages.map((scene) => nameSize(scene.size === 'phone' ? VIEWPORTS.mobile : size));

	return [
		...(pages.length > 0 ? [`The window of the page is ${[...new Set(sizes)].join(', and ')}.`] : []),
		...pages
			.filter((scene) => isElsewhere(scene, screen))
			.map(
				({ title, size: show }) =>
					`"${title}" is on a ${show}, because the change does not show there on a ${otherScreen(show)}.`,
			),
	];
}

/** Says how input was shown, when a scene shows some. */
function describeInput(scenes) {
	return scenes.some(({ kind }) => kind === 'input')
		? ['The file browser is drawn for this video, and shows the files that the demo then uses.']
		: [];
}

/** Returns what happens on a page, step by step. */
function describeSteps(steps, isTouched) {
	return steps.filter(({ action }) => !['store', 'wait'].includes(action)).map((step) => sayStep(step, isTouched));
}

/**
 * Throws when nothing in the demo worked, because a refusal shows nobody how to use the change. After input that a viewer
 * has seen, a refusal can be the answer that the change is about, such as that of a validator.
 */
function requireWork(scenes, recordings) {
	if (
		scenes.every(({ kind }) => !['input', 'ui', 'file'].includes(kind)) &&
		recordings.every(({ status }) => status !== 0)
	) {
		const codes = recordings.map(({ command, status }) => `${code(command)} exited with code ${status}`);

		throw new CliError(
			`no command of the demo succeeded: ${codes.join(', ')}. Show the change doing its work, with synthetic input where it needs some`,
		);
	}
}

/** Returns what the text says of a scene, once it is ready. */
function describeScene({ kind, title, text, path, file, open, size }, { recording, steps = [] }) {
	if (kind === 'text') {
		return `${title}: the card shows ${code(text)}.`;
	}

	if (kind === 'input') {
		return `${title}: opens ${open.map((opened) => code(opened.file)).join(', then ')} in ${code(path)}.`;
	}

	if (kind === 'cli') {
		return `${title}: ${code(recording.command)} exits with code ${recording.status}.`;
	}

	const what = kind === 'ui' ? `the page ${code(path)}` : code(file);

	return `${title}: ${[`Open ${what}`, ...describeSteps(steps, size === 'phone')].join('. ')}.`;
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

/** Films scenes, and keeps no film that shows what can be about a real person. */
async function filmSynthetic({ browser, commits }, ...scenes) {
	const filmed = await filmScenes(browser, ...scenes);

	await requireSynthetic(commits, filmed.personal, 'the film of the demo');

	return filmed;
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

		const { clips, ...found } = await filmSynthetic(live, ready);
		const pageSteps = ready.filter(({ kind }) => kind === 'page').map(({ steps }) => steps);

		return {
			clips: clips.map((clip) => [clip]),
			compared: false,
			steps: scenes.map((scene, index) => describeScene(scene, ready[index])),
			notes: [
				...describeInput(scenes),
				...describeCommands(ready),
				...(pageSteps.length > 0 ? describePages(pageSteps.flat(), found, live.run) : []),
				...describeScreens(scenes, live.run.screen, FILMED),
			],
			proof: await proveScenes(live, scenes, { head: ready, wasFilmed: true }, options),
		};
	});
}

/** Films the input that comes before a comparison. It is the same on both commits, so one window shows it. */
async function filmInput(live, scenes, ready) {
	const input = ready.slice(0, -1);
	const { clips } = input.length > 0 ? await filmSynthetic(live, input, WIDE) : { clips: [] };

	return {
		clips: clips.map((clip) => [clip]),
		steps: input.map((shown, index) => describeScene(scenes[index], shown)),
		notes: describeInput(scenes),
	};
}

/** Films the last scene in the size of one of two windows. */
const filmLast = (live, ready) => filmSynthetic(live, ready.slice(-1), PANE, ready.length - 1);

/** Films a page on both commits, or on head alone when base cannot do a step. */
async function comparePages(shared, data) {
	const { scenes } = data;
	const { impossible, ...compared } = await withScenes(shared, data, async (live, options) => {
		const film = async (prepared, ready) => ({ prepared, ...(await filmLast(live, ready)) });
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
		const proof = await proveScenes(live, scenes, ready, options, PANE);
		const input = await filmInput(live, scenes, ready.head);
		const { steps } = ready.head.at(-1);

		return {
			clips: [...input.clips, filmed.flatMap(({ clips }) => clips)],
			compared: true,
			proof,
			steps: [...input.steps, ...describeSteps(steps, scenes.at(-1).size === 'phone')],
			notes: [
				...input.notes,
				...describePages(
					steps,
					{
						emails: base.value.emails + head.value.emails,
						answers: SIDES.flatMap((side, index) =>
							filmed[index].answers.map((answer) => `On ${side}, ${answer}`),
						),
					},
					live.run,
				),
				...describeScreens(scenes, live.run.screen, PANE),
			],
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

/** Says with which code a command ended on each commit, and which line it prints that differs, where one does. */
function describeOutputs(base, head, place) {
	const exits =
		base.status === head.status
			? `${head.status} both before and after`
			: `${base.status} before and ${head.status} after`;
	const line = place?.startsWith('line ') && !place.includes('"exit code ') ? ` Of what it prints, ${place}.` : '';

	return `${code(head.command)} exits with code ${exits}.${line}`;
}

/** Runs a command on both commits and films what each printed. */
function compareCommands(shared, data) {
	const { scenes } = data;

	return withScenes(shared, data, async (live, options) => {
		const prepared = await prepareBase(live, scenes, options);
		const sides = [prepared.ready, await prepareScenes(live, scenes, 'head', options)];
		const recordings = sides.map((ready) => ready.at(-1).recording);
		const [base, head] = recordings;

		requireWork(scenes, [head]);

		const proof = await proveScenes(live, scenes, { base: prepared, head: sides[1] }, options);
		const filmed = await Promise.all(sides.map((ready) => filmLast(live, ready)));
		const input = await filmInput(live, scenes, sides[1]);

		return {
			clips: [...input.clips, filmed.flatMap(({ clips }) => clips)],
			compared: true,
			steps: [...input.steps, describeOutputs(base, head, proof.places?.get(scenes.length - 1))],
			notes: [...input.notes, ...describeCommands(sides.map((ready) => ready.at(-1)))],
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
	const { show } = live.run.screen;
	const scenes = data.scenes.map((scene) => (scene.kind === 'ui' ? { size: show, ...scene } : scene));
	const shown = { ...data, scenes };

	if (!data.compare) {
		return filmInOrder(live, shown);
	}

	return scenes.at(-1).kind === 'ui' ? comparePages(live, shown) : compareCommands(live, shown);
}
