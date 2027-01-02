// The form of the demo, and its checks.
import { kindOf } from '../applicability.mjs';
import { checkCovers } from './change.mjs';
import {
	COMMAND_RULE,
	MAX_FILE_TEXT,
	STEP_RULES,
	checkAddedFiles,
	checkCommand,
	checkEnv,
	checkPage,
	isInside,
	listOf,
} from './checker.mjs';
import { MAX_OPENED, checkInputScene, checkInputs } from './input-scenes.mjs';
import { MAX_CALL, MAX_COMMAND, checkOnCamera } from './on-camera.mjs';

/** The most of each thing that the form holds. */
const MAX_SCENES = 6;
const MAX_CARD = 300;
const MAX_FILES = 6;
const MAX_PREPARE = 3;
const MAX_CHANGED_FILES = 5;
const MAX_REASON = 200;

/** The most characters of the texts that each stand on one line of the video. */
const MAX_CHANGE = 110;
const MAX_SYNTHETIC = 80;

/** A command that only says how to use a program. */
const HELP_COMMAND = /(?:^|\s)(?:--?help|-h|--?version|help|version)\s*$|^\s*\S+\s+-v\s*$/i;

/** Actions with which a person uses a page, and how many different steps with one a demo of a new page needs. */
const USES = [
	'click',
	'drag',
	'hold',
	'fill',
	'select',
	'press',
	'hover',
	'scrollTo',
	'type',
	'doubleClick',
	'rightClick',
];
const FEWEST_USES_WHEN_NEW = 3;

/** Kinds of files whose change nobody sees in use. */
const NEVER_SHOWN = ['test', 'lockfile'];

/** Fields that tie a scene to the change. */
const SCOPE = ['shows', 'sameBefore'];

/** The fields of the form. */
const FIELDS = ['title', 'summary', 'synthetic', 'files', 'prepare', 'env', 'start', 'noInput', 'scenes', 'compare'];

/** Kinds of scenes that lead to the change, and show none of it themselves. */
const LEADS_IN = ['text', 'input'];

/** The fields of each kind of scene, and what checks them. */
const SCENES = {
	text: {
		fields: ['text', 'note'],
		check: (check, scene, path) => {
			check.words(scene.text, `${path}.text`, MAX_CARD);

			if (scene.note) {
				check.prose(scene.note, `${path}.note`, 200);
			}
		},
	},
	input: { fields: ['path', 'open'], check: checkInputScene },
	cli: {
		fields: ['command', 'calls', 'callsIn', ...SCOPE],
		check: (check, scene, path) => checkCommand(check, scene.command, `${path}.command`),
	},
	ui: {
		fields: ['path', 'steps', 'colorScheme', 'size', ...SCOPE],
		check: (check, scene, path, { things }) => {
			check.list(scene.steps, `${path}.steps`, 1, 12);
			checkPage(check, { ...scene, steps: scene.steps ?? [] }, path, { things });

			if (scene.size !== undefined && !['desktop', 'phone'].includes(scene.size)) {
				check.add(
					`${path}.size`,
					'must be desktop or phone, or be left out for the screen that `change` is shown on',
				);
			}
		},
	},
	file: {
		fields: ['file', 'steps', ...SCOPE],
		check: (check, scene, path) => {
			if (check.text(scene.file, `${path}.file`, 300) && !isInside(scene.file)) {
				check.add(`${path}.file`, 'must be a path inside `app.dir`; let a command copy the file there');
			}

			checkPage(check, { steps: [], ...scene, path: '/' }, path);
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
function checkScope(check, { kind, title, shows, sameBefore }, path, context) {
	const { files } = context;

	if (shows === undefined) {
		if (!LEADS_IN.includes(kind)) {
			check.add(
				`${path}.shows`,
				'is missing: name the `change` this scene shows, the behaviours it `covers` and the changed `files` it comes from. Remove a scene that shows none, and run a command that only gets the demo ready in `prepare`',
			);
		}

		return;
	}

	checkCovers(check, shows?.covers, `${path}.shows.covers`, context);
	check.keys(shows, `${path}.shows`, ['covers', 'change', 'files']);

	const proof = { beside: listOf(shows?.files).map((file) => ({ patch: file })), about: title };

	check.statement(shows?.change, `${path}.shows.change`, MAX_CHANGE, proof);

	if (sameBefore !== undefined) {
		check.statement(sameBefore, `${path}.sameBefore`, MAX_REASON, proof);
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

/** Returns whether a path names a web page. */
const isWebPage = (file) => /\.html?$/i.test(file);

/** Checks that a demo's scenes show the change at work, in an order that can play. */
function checkScenes(check, scenes, path, files) {
	const kinds = scenes.map(({ kind }) => kind);
	const working = scenes.filter(
		({ kind, command }) => !LEADS_IN.includes(kind) && !(kind === 'cli' && onlyHelps(command)),
	);

	if (scenes.length > 0 && working.length === 0) {
		check.add(
			path,
			'show no work: a card, input alone, help text or a version is not a demo. Run the change with ordinary or synthetic input, and show what comes out',
		);
	}

	if (kinds.includes('file') && !kinds.slice(0, kinds.indexOf('file')).includes('cli')) {
		check.add(`${path}[${kinds.indexOf('file')}]`, 'needs an earlier `cli` scene that makes the file');
	}

	const pages = scenes.filter(({ kind, file }) => kind === 'file' && isWebPage(file));
	const isNew = pages
		.flatMap(({ shows }) => listOf(shows?.files))
		.some((shown) => files.some(({ path: file, status }) => file === shown && status === 'added'));
	const fewest = isNew ? FEWEST_USES_WHEN_NEW : 1;
	const uses = pages
		.flatMap(({ file, steps }) => listOf(steps).map((step) => ({ file, ...step })))
		.filter(({ action }) => USES.includes(action));

	for (const [index, { kind, file, steps }] of scenes.entries()) {
		const isUnused =
			kind === 'file' && isWebPage(file) && !listOf(steps).some((step) => USES.includes(step?.action));

		if (isUnused && uses.length > 0) {
			check.add(
				`${path}[${index}].steps`,
				'point at no part of the page, so the camera shows all of it and nobody can read it. Add a step on the part that changed, such as `scrollTo`, `hover` or `click`, or remove the scene',
			);
		}
	}

	if (pages.length > 0 && new Set(uses.map((use) => JSON.stringify(use))).size < fewest) {
		check.add(
			path,
			`open a web page that a command made without using what the pull request changes on it. Use that with at least ${fewest} different ${fewest === 1 ? 'step' : 'steps'}, such as ${USES.join(', ')}`,
		);
	}
}

/** Checks what gets a demo ready off camera, and that its video says which data is synthetic. */
function checkPreparation(check, { files, prepare = [], env, start, synthetic, scenes }, path, { hasScene, setup }) {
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

	const stored = scenes.flatMap(({ steps }) => listOf(steps)).filter((step) => step?.action === 'store');
	const isSet = hasScene && scenes.some(({ kind }) => kind === 'ui');
	const hasSynthetic = files?.length > 0 || Object.keys(env ?? {}).length > 0 || stored.length > 0 || isSet;

	if (hasSynthetic && !synthetic) {
		check.add(
			`${path}.synthetic`,
			'is missing: say which data in the video is synthetic, as in "The patient is synthetic"',
		);
	} else if (synthetic) {
		check.statement(synthetic, `${path}.synthetic`, MAX_SYNTHETIC, {
			beside: [{ form: { files, prepare, env, start, stored } }, ...(isSet ? setup : [])],
		});
	}
}

/** Checks that a comparison plays one scene on both commits, after the input that both of them get. */
function checkCompare(check, compare, kinds, path) {
	if (compare !== undefined && typeof compare !== 'boolean') {
		check.add(path, 'must be true or false');
	} else if (
		compare &&
		!(['ui', 'cli'].includes(kinds.at(-1)) && kinds.slice(0, -1).every((kind) => kind === 'input'))
	) {
		check.add(path, 'needs exactly one scene of the kind ui or cli, with only `input` scenes before it');
	}
}

/** What to fill in, what the form does not show, and how it is checked. */
export const demo = {
	form: {
		title: '',
		summary: '',
		synthetic: '',
		files: [{ path: 'demo/guide/package/draft.json', text: '' }],
		prepare: [],
		env: {},
		scenes: [
			{ kind: 'input', title: '', path: 'demo/guide', open: [{ file: 'package/draft.json', look: '' }] },
			{ kind: 'cli', title: '', command: '', shows: { covers: [''], change: '', files: [''] } },
			{
				kind: 'ui',
				title: '',
				path: '/',
				steps: [{ action: 'click', selector: '' }],
				shows: { covers: [''], change: '', files: [''] },
			},
			{ kind: 'text', title: '', text: '', note: '' },
			{ kind: 'file', title: '', file: '', steps: [], shows: { covers: [''], change: '', files: [''] } },
		],
		compare: false,
	},
	rules: [
		`Demo: one video of the change in use, 1 to ${MAX_SCENES} scenes and under 60 seconds in all. It answers in this order: how do I use it, what does it do, and what do I get? The person of \`usedBy\` meets the \`situation\`, and sees what is different after the change. Make it when a person can use, run or see what the change adds or alters: a page, a command, a tool, a plugin, an API, a library, a game, or a file that one of them makes. **Skip it only** when what people see and get is the same, as after a refactor or a speed-up, or when it cannot run here even with synthetic data, as with a tool that only an AI agent can run. That nobody asked for a demo, or that nothing moves on a screen, is no reason.`,
		`**Film it where that person is**: on a page of the project when one reaches the behaviour, else with a command of the project, else with a one-line call for a library. A demo that is only a terminal is the last choice, and a terminal is shown only when the change alters what that command does or prints. A small change to a page needs one short \`ui\` scene. A new tool needs its command, the run, and its result opened and used, the most visual result first. A restyled application gets one \`ui\` scene with \`compare\`, and no tour.`,
		`**The situation comes before the result, and a command after what it reads**: an \`input\` scene, or a page. \`input\` shows a folder or a tar archive inside \`app.dir\` in a file browser. The pointer opens 1 to ${MAX_OPENED} of its files, and \`look\` is text from the one line in each that matters. A later scene has to use the same files. For a bucket or a server, show the local folder that its stand-in serves. \`noInput\` gives the reason when a command reads nothing. A command that names a file or folder which \`files\` or \`prepare\` made is refused, whatever \`noInput\` says, unless an \`input\` scene before it shows that.`,
		`\`cli\` runs a command of the project, of up to ${MAX_COMMAND} characters, as its user types it and without filters that take the output apart, and shows its output. \`ui\` opens a page of the project. \`file\` opens what an earlier command made, by its path inside \`app.dir\`: a web page, a picture, or text. Each web page needs a step on the part that changed, because the camera moves close to what a step acts on, and only then can a viewer read it. \`text\` types a card of up to ${MAX_CARD} characters, with a \`note\` that says where a person types it. For a tool that a person starts through an agent, a chat, or another program, open with a card that holds the request they type, and then run the tool's own command.`,
		`Scenes run once each, in order, and keep what the one before made or saved. \`build\` plays each several times, so a step that uses something up on the server needs steps that put it back. Every page is on the screen that \`change\` is shown on. Add "size" to a scene only when \`build\` says that the change shows on another one. The pointer, the camera and the pauses are made for you, so \`wait\` is only for something that moves by itself.`,
		`Add "compare":true to play base beside head, for a change that shows best against the old behaviour, such as a fix or another answer to the same input. The scenes are then any \`input\` first, and one \`ui\` or \`cli\` scene, which gets the same input on both commits.`,
		`**It shows the change, not the project**: leave out every page, feature and step that works the same without the pull request, except a step needed to reach what changed. \`shows\` is required on every \`cli\`, \`ui\` and \`file\` scene: \`change\` says in up to ${MAX_CHANGE} characters what is different after the pull request, and stands under the title, and \`files\` names 1 to ${MAX_CHANGED_FILES} changed files that make it so. \`build\` plays each scene on the base commit too, and refuses one that looks or prints the same there: take it out, or change its steps so that they reach the difference. Add "sameBefore", with the reason in up to ${MAX_REASON} characters, only when no still picture or output can show a real change, such as a smoother animation.`,
		`A title says what the person does, and the title of the first command names the tool, as in "Check the guide with mytool". \`synthetic\` says in up to ${MAX_SYNTHETIC} characters which data is synthetic. It is required whenever you wrote some, as with \`files\`, \`env\` or a \`store\` step.`,
		`**It shows use, not slides.** Steps have to change the page visibly, with ${FEWEST_USES_WHEN_NEW} different ones on a page made by a file that the pull request adds: drag the new slider, open the fixed menu, play the new level. \`build\` refuses a demo that stands still for too long, and says when. Then use the changed part again or make the scene shorter, and never add an unrelated step. It does the real work with ordinary input, never only help text, a version or a set-up step. A refusal counts only when it is what the change is about.`,
		`Only what the project has, and input, is on camera, never a script, a page or a control that you wrote. \`files\` holds up to ${MAX_FILES} synthetic inputs, valid for their format, or stand-ins of ${MAX_FILE_TEXT} characters each, which are there only while the demo runs, and \`build\` refuses a scene that runs or opens a stand-in. \`prepare\` holds up to ${MAX_PREPARE} commands that run off camera before the first scene, on each commit, such as one that packs the input. \`env\` sets synthetic values for the demo alone, such as {"NODE_OPTIONS":"--require ./demo/service.cjs"} to load a stand-in for a service behind the project's own command. \`start\` serves the pages of the demo when they need another server than \`app.start\`.`,
		`For a library without a command, a \`cli\` scene may call the function that its users call, in one line of code of up to ${MAX_CALL} characters, and names it in \`calls\`. When no file in \`shows\` holds that function, \`callsIn\` is the path of the project's file that does. Commands run in \`app.dir\` without your sign-ins, and \`{url}\` in one is the address of the running application.`,
		COMMAND_RULE,
		...STEP_RULES,
	],
	/** Returns the behaviours it shows. */
	covers: ({ scenes }) => scenes.flatMap(({ shows }) => shows?.covers ?? []),
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		const { files, getFile } = context;

		check.keys(data, path, FIELDS);
		check.prose(data.title, `${path}.title`, 90);
		check.statement(data.summary, `${path}.summary`, 400);
		checkAddedFiles(check, data.files, `${path}.files`, MAX_FILES);

		const scenes = check.list(data.scenes, `${path}.scenes`, 1, MAX_SCENES);

		scenes.forEach((scene, index) => {
			const at = `${path}.scenes[${index}]`;

			check.prose(scene.title, `${at}.title`, 90);

			if (Object.hasOwn(SCENES, scene.kind)) {
				check.keys(scene, at, ['kind', 'title', ...SCENES[scene.kind].fields]);
				SCENES[scene.kind].check(check, scene, at, context);
				checkScope(check, scene, at, context);
			} else {
				check.add(`${at}.kind`, `must be one of ${Object.keys(SCENES).join(', ')}`);
			}
		});
		checkScenes(check, scenes, `${path}.scenes`, files);
		checkPreparation(check, { ...data, scenes }, path, context);
		await checkOnCamera(check, { ...data, scenes }, path, { getFile });

		checkInputs(check, { ...data, scenes }, path);
		checkCompare(
			check,
			data.compare,
			scenes.map(({ kind }) => kind),
			`${path}.compare`,
		);
	},
};
