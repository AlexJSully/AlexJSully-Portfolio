// The form of the demo, and its checks.
import { kindOf } from '../applicability.mjs';
import {
	COMMAND_RULE,
	MAX_FILE_TEXT,
	STEP_RULES,
	checkAddedFiles,
	checkCommand,
	checkPage,
	isInside,
} from './checker.mjs';

/** Limits of the form: the most scenes and files, and the most characters of a card, a change, and a reason. */
const MAX_SCENES = 6;
const MAX_CARD = 300;
const MAX_FILES = 3;
const MAX_CHANGE = 160;
const MAX_CHANGED_FILES = 5;
const MAX_REASON = 200;

/** A command that only says how to use a program. */
const HELP_COMMAND = /(?:^|\s)(?:--?help|-h|--?version|help|version)\s*$|^\s*\S+\s+-v\s*$/i;

/** Actions with which a person uses a page, and how many different ones a page needs whose maker is new. */
const USES = ['click', 'drag', 'fill', 'select', 'press', 'hover', 'scrollTo'];
const FEWEST_USES_WHEN_NEW = 3;

/** Kinds of files whose change nobody sees in use. */
const NEVER_SHOWN = ['test', 'lockfile'];

/** Fields that tie a scene to the change. */
const SCOPE = ['shows', 'sameBefore'];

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
		fields: ['command', ...SCOPE],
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
		if (['ui', 'file'].includes(kind)) {
			check.add(
				`${path}.shows`,
				'is missing: name the `change` this scene shows and the changed `files` it comes from. Remove a scene that shows none',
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
	} else if (working.length > 0 && working.every(({ kind, shows }) => kind === 'cli' && shows === undefined)) {
		check.add(path, 'do not say what they show: add `shows` to the command whose output the pull request changes');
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

/** What to fill in, what the form does not show, and how it is checked. */
export const demo = {
	form: {
		title: '',
		summary: '',
		files: [{ path: 'demo/input.json', text: '' }],
		scenes: [
			{ kind: 'text', title: '', text: '', note: '' },
			{ kind: 'cli', title: '', command: '', shows: { change: '', files: [''] } },
			{ kind: 'file', title: '', file: '', steps: [], shows: { change: '', files: [''] } },
			{
				kind: 'ui',
				title: '',
				path: '/',
				steps: [{ action: 'click', selector: '' }],
				shows: { change: '', files: [''] },
			},
		],
	},
	rules: [
		...STEP_RULES,
		COMMAND_RULE,
		`Demo: 1 to ${MAX_SCENES} scenes, under 60 seconds in all, that show the change and nothing that works the same without it. \`text\` types a card of up to ${MAX_CARD} characters, with a \`note\` that says where a person types it. \`cli\` runs a command and shows its output. \`ui\` opens a page of the application. \`file\` opens what an earlier command made, by its path inside \`app.dir\`: a web page with steps, a picture, or text. Scenes run once each, in order, and keep what the one before made or saved. The page is 1600 by 1000. The pointer, the camera and the pauses are made for you, so \`wait\` is only for something that moves by itself.`,
		`\`shows\` is required on every \`ui\` and \`file\` scene, and on a \`cli\` scene whose output is what changed; a \`cli\` scene without it only prepares the next one. \`change\` says in up to ${MAX_CHANGE} characters what is different after the pull request, and \`files\` names 1 to ${MAX_CHANGED_FILES} changed files that make it so. \`build\` plays each scene on the base commit too, and refuses one that looks or prints the same there, and several \`ui\` scenes that only look different. Add "sameBefore", with the reason in up to ${MAX_REASON} characters, only when no still picture or output can show a real change, such as a smoother animation. The demo prints that reason.`,
		`Steps have to change the page visibly: a page made by a file that the pull request adds needs ${FEWEST_USES_WHEN_NEW} different ones. \`build\` refuses a demo in which nothing on the page changes for more than 2 seconds in a row or for more than half of it, and says when.`,
		`Commands run in \`app.dir\` without your sign-ins, and \`{url}\` in one is the address of the running application. \`files\` holds up to ${MAX_FILES} scripts or made-up inputs of ${MAX_FILE_TEXT} characters each, which are there only while the demo runs. Add "compare":true to a demo of one \`ui\` or \`cli\` scene to play base beside head, for a change that is hard to notice without the old behaviour, such as a fix.`,
	],
	/** Checks the filled-in form. */
	check(check, data, path, { files }) {
		check.keys(data, path, ['title', 'summary', 'files', 'scenes', 'compare']);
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

		if (data.compare !== undefined && typeof data.compare !== 'boolean') {
			check.add(`${path}.compare`, 'must be true or false');
		} else if (data.compare && !(scenes.length === 1 && ['ui', 'cli'].includes(scenes[0].kind))) {
			check.add(`${path}.compare`, 'needs exactly one scene, of the kind ui or cli');
		}
	},
};
