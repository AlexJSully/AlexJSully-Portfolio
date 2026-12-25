// The form of the demo, and its checks.
import { kindOf } from '../applicability.mjs';
import {
	COMMAND_RULE,
	MAX_FILE_TEXT,
	STEP_RULES,
	checkAddedFiles,
	checkCommand,
	checkEnv,
	checkPage,
	isInside,
} from './checker.mjs';
import { checkOnCamera } from './on-camera.mjs';

/** The most of each thing that the form holds. */
const MAX_SCENES = 6;
const MAX_CARD = 300;
const MAX_FILES = 3;
const MAX_PREPARE = 3;
const MAX_CHANGED_FILES = 5;
const MAX_REASON = 200;

/** The most characters of the texts that each stand on one line of the video. */
const MAX_CHANGE = 110;
const MAX_MADE_UP = 80;

/** A command that only says how to use a program. */
const HELP_COMMAND = /(?:^|\s)(?:--?help|-h|--?version|help|version)\s*$|^\s*\S+\s+-v\s*$/i;

/** Actions with which a person uses a page, and how many different ones a page needs whose maker is new. */
const USES = ['click', 'drag', 'fill', 'select', 'press', 'hover', 'scrollTo', 'type', 'doubleClick', 'rightClick'];
const FEWEST_USES_WHEN_NEW = 3;

/** Kinds of files whose change nobody sees in use. */
const NEVER_SHOWN = ['test', 'lockfile'];

/** Fields that tie a scene to the change. */
const SCOPE = ['shows', 'sameBefore'];

/** The fields of the form. */
const FIELDS = ['title', 'summary', 'madeUp', 'files', 'prepare', 'env', 'start', 'scenes', 'compare'];

/** The fields of each kind of scene, and what checks them. */
const SCENES = {
	text: {
		fields: ['text', 'note'],
		check: (check, scene, path) => {
			check.text(scene.text, `${path}.text`, MAX_CARD);

			if (scene.note) {
				check.text(scene.note, `${path}.note`, 200);
			}
		},
	},
	cli: {
		fields: ['command', 'calls', ...SCOPE],
		check: (check, scene, path) => checkCommand(check, scene.command, `${path}.command`),
	},
	ui: {
		fields: ['path', 'steps', 'colorScheme', ...SCOPE],
		check: (check, scene, path) => {
			check.list(scene.steps, `${path}.steps`, 1, 12);
			checkPage(check, { ...scene, steps: scene.steps ?? [] }, path);
		},
	},
	file: {
		fields: ['file', 'steps', ...SCOPE],
		check: (check, scene, path) => {
			if (check.text(scene.file, `${path}.file`, 300) && !isInside(scene.file)) {
				check.add(`${path}.file`, 'must be a path inside `app.dir`; let a command copy the file there');
			}

			checkPage(check, { path: '/', steps: scene.steps ?? [] }, path);
		},
	},
};

/** Returns whether every part of a command line only prints help or a version. */
function onlyHelps(command) {
	return String(command ?? '')
		.split(/&&|\|\||[;|\n]/)
		.filter((part) => part.trim())
		.every((part) => HELP_COMMAND.test(part));
}

/** Checks which part of the change a scene shows. */
function checkScope(check, { kind, shows, sameBefore }, path, files) {
	if (shows === undefined) {
		if (kind !== 'text') {
			check.add(
				`${path}.shows`,
				'is missing: name the `change` this scene shows and the changed `files` it comes from. Remove a scene that shows none, and run a command that only gets the demo ready in `prepare`',
			);
		}

		return;
	}

	check.keys(shows, `${path}.shows`, ['change', 'files']);
	check.text(shows?.change, `${path}.shows.change`, MAX_CHANGE);

	if (sameBefore !== undefined) {
		check.text(sameBefore, `${path}.sameBefore`, MAX_REASON);
	}

	check.list(shows?.files, `${path}.shows.files`, 1, MAX_CHANGED_FILES).forEach((file, index) => {
		const at = `${path}.shows.files[${index}]`;

		if (!files.some((changed) => changed.path === file)) {
			check.add(at, `${JSON.stringify(file)} is not a file that the pull request changes`);
		} else if (NEVER_SHOWN.includes(kindOf(file))) {
			check.add(
				at,
				`${file} is a ${kindOf(file)}, which nobody sees in use; name the file whose change the scene shows`,
			);
		}
	});
}

/** Checks that a demo's scenes show the change at work, in an order that can play. */
function checkScenes(check, scenes, path, files) {
	const kinds = scenes.map(({ kind }) => kind);
	const working = scenes.filter(({ kind, command }) => kind !== 'text' && !(kind === 'cli' && onlyHelps(command)));

	if (scenes.length > 0 && working.length === 0) {
		check.add(
			path,
			'show no work: a card, help text or a version is not a demo. Run the change with ordinary or made-up input, and show what comes out',
		);
	}

	if (kinds.includes('file') && !kinds.slice(0, kinds.indexOf('file')).includes('cli')) {
		check.add(`${path}[${kinds.indexOf('file')}]`, 'needs an earlier `cli` scene that makes the file');
	}

	const pages = scenes.filter(({ kind, file }) => kind === 'file' && /\.html?$/i.test(file));
	const isNew = pages
		.flatMap(({ shows }) => (Array.isArray(shows?.files) ? shows.files : []))
		.some((shown) => files.some(({ path: file, status }) => file === shown && status === 'added'));
	const fewest = isNew ? FEWEST_USES_WHEN_NEW : 1;
	const uses = pages
		.flatMap(({ file, steps }) => (Array.isArray(steps) ? steps : []).map((step) => ({ file, ...step })))
		.filter(({ action }) => USES.includes(action));

	if (pages.length > 0 && new Set(uses.map((use) => JSON.stringify(use))).size < fewest) {
		check.add(
			path,
			`open a web page that a command made without using what the pull request changes on it. Use that with at least ${fewest} different ${fewest === 1 ? 'step' : 'steps'}, such as ${USES.join(', ')}`,
		);
	}
}

/** Checks what gets a demo ready off camera, and that its video says which data is made up. */
function checkPreparation(check, { files, prepare = [], env, start, madeUp, scenes }, path) {
	check
		.list(prepare, `${path}.prepare`, 0, MAX_PREPARE)
		.forEach((command, index) => checkCommand(check, command, `${path}.prepare[${index}]`));
	checkEnv(check, env, `${path}.env`);

	if (start !== undefined) {
		checkCommand(check, start, `${path}.start`);

		if (!scenes.some(({ kind }) => kind === 'ui')) {
			check.add(`${path}.start`, 'serves the page of a `ui` scene, and there is none; leave it out');
		}
	}

	const isStored = scenes.some(({ steps }) => Array.isArray(steps) && steps.some((step) => step?.action === 'store'));
	const hasMadeUp = files?.length > 0 || Object.keys(env ?? {}).length > 0 || isStored;

	if (hasMadeUp && !madeUp) {
		check.add(
			`${path}.madeUp`,
			'is missing: say which data in the video is not real, as in "The patient is made up"',
		);
	} else if (madeUp) {
		check.text(madeUp, `${path}.madeUp`, MAX_MADE_UP);
	}
}

/** What to fill in, what the form does not show, and how it is checked. */
export const demo = {
	form: {
		title: '',
		summary: '',
		madeUp: '',
		files: [{ path: 'demo/input.json', text: '' }],
		prepare: [],
		env: {},
		scenes: [
			{
				kind: 'ui',
				title: '',
				path: '/',
				steps: [{ action: 'click', selector: '' }],
				shows: { change: '', files: [''] },
			},
			{ kind: 'text', title: '', text: '', note: '' },
			{ kind: 'cli', title: '', command: '', shows: { change: '', files: [''] } },
			{ kind: 'file', title: '', file: '', steps: [], shows: { change: '', files: [''] } },
		],
	},
	rules: [
		...STEP_RULES,
		COMMAND_RULE,
		`Demo: 1 to ${MAX_SCENES} scenes, under 60 seconds in all, that show the change and nothing that works the same without it. \`text\` types a card of up to ${MAX_CARD} characters, with a \`note\` that says where a person types it. \`cli\` runs a command of the project and shows its output. \`ui\` opens a page of the project. \`file\` opens what an earlier command made, by its path inside \`app.dir\`: a web page with steps, a picture, or text. Scenes run once each, in order, and keep what the one before made or saved. The page is 1600 by 1000. The pointer, the camera and the pauses are made for you, so \`wait\` is only for something that moves by itself.`,
		`The video has to explain itself. A title says what the person does. \`shows\` is required on every scene but \`text\`: \`change\` says in up to ${MAX_CHANGE} characters what is different after the pull request, and stands under the title, and \`files\` names 1 to ${MAX_CHANGED_FILES} changed files that make it so. \`build\` plays each scene on the base commit too, and refuses one that looks or prints the same there, and several \`ui\` scenes that only look different. Add "sameBefore", with the reason in up to ${MAX_REASON} characters, only when no still picture or output can show a real change, such as a smoother animation. The demo prints that reason. \`madeUp\` says in up to ${MAX_MADE_UP} characters which data is not real, and stays on screen. It is required with \`files\`, \`env\` or a \`store\` step.`,
		`Steps have to change the page visibly: a page made by a file that the pull request adds needs ${FEWEST_USES_WHEN_NEW} different ones. \`build\` refuses a demo in which nothing on the page changes for more than 2 seconds in a row or for more than half of it, and says when.`,
		`Only what the project has is on camera. \`files\` holds up to ${MAX_FILES} made-up inputs or stand-ins of ${MAX_FILE_TEXT} characters each, which are there only while the demo runs, and \`build\` refuses a scene that runs or opens one. \`prepare\` holds up to ${MAX_PREPARE} commands that run off camera before the first scene, on each commit. \`env\` sets made-up values for the demo alone, such as {"NODE_OPTIONS":"--require ./demo/service.cjs"} to load a stand-in for a service behind the project's own command. \`start\` serves the pages of the demo when they need another server than \`app.start\`. For a library without a command, a \`cli\` scene may call the changed function in one line of code, and names it in \`calls\`. Commands run in \`app.dir\` without your sign-ins, and \`{url}\` in one is the address of the running application. Add "compare":true to a demo of one \`ui\` or \`cli\` scene to play base beside head, for a change that is hard to notice without the old behaviour, such as a fix.`,
	],
	/** Checks the filled-in form. */
	async check(check, data, path, { files, getFile }) {
		check.keys(data, path, FIELDS);
		check.text(data.title, `${path}.title`, 90);
		check.text(data.summary, `${path}.summary`, 400);
		checkAddedFiles(check, data.files, `${path}.files`, MAX_FILES);

		const scenes = check.list(data.scenes, `${path}.scenes`, 1, MAX_SCENES);

		scenes.forEach((scene, index) => {
			const at = `${path}.scenes[${index}]`;

			check.text(scene.title, `${at}.title`, 90);

			if (Object.hasOwn(SCENES, scene.kind)) {
				check.keys(scene, at, ['kind', 'title', ...SCENES[scene.kind].fields]);
				SCENES[scene.kind].check(check, scene, at);
				checkScope(check, scene, at, files);
			} else {
				check.add(`${at}.kind`, `must be one of ${Object.keys(SCENES).join(', ')}`);
			}
		});
		checkScenes(check, scenes, `${path}.scenes`, files);
		checkPreparation(check, { ...data, scenes }, path);
		await checkOnCamera(check, { ...data, scenes }, path, { getFile });

		if (data.compare !== undefined && typeof data.compare !== 'boolean') {
			check.add(`${path}.compare`, 'must be true or false');
		} else if (data.compare && !(scenes.length === 1 && ['ui', 'cli'].includes(scenes[0].kind))) {
			check.add(`${path}.compare`, 'needs exactly one scene, of the kind ui or cli');
		}
	},
};
