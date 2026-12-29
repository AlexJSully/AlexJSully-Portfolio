// Checks that a demo shows what the project works on: made-up or real input that a later scene uses.
import { posix } from 'node:path';
import { isInside } from './checker.mjs';
import { madeFileIn, standInsIn } from './on-camera.mjs';

/** The most files that one scene opens, and the most characters of the text that it points at and of a reason. */
export const MAX_OPENED = 3;
const MAX_LOOK = 120;
const MAX_REASON = 200;

/** Kinds of scenes that show more than a terminal does. */
const SHOWS_MORE = ['input', 'ui', 'file'];

/** Returns whether a path is a folder, or is inside one. */
const isWithin = (path, folder) => path === folder || path.startsWith(`${folder}/`);

/**
 * Checks the fields of a scene that shows input.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ path?: unknown, open?: unknown }} scene The scene.
 * @param {string} at Its path in the data.
 */
export function checkInputScene(check, scene, at) {
	if (check.text(scene.path, `${at}.path`, 300) && (!isInside(scene.path) || posix.normalize(scene.path) === '.')) {
		check.add(`${at}.path`, 'must be a folder or a tar archive inside `app.dir`');
	}

	check.list(scene.open, `${at}.open`, 1, MAX_OPENED).forEach((opened, index) => {
		const place = `${at}.open[${index}]`;

		check.keys(opened, place, ['file', 'look']);

		if (check.text(opened?.file, `${place}.file`, 300) && !isInside(opened.file)) {
			check.add(`${place}.file`, "must be a path inside the scene's `path`");
		}

		if (check.text(opened?.look, `${place}.look`, MAX_LOOK) && opened.look.includes('\n')) {
			check.add(`${place}.look`, 'must be text from one line of the file');
		}
	});
}

/** Returns the demo's files that run, or that a program of the project loads. None of them is input. */
function programsOf({ files, prepare, env, start, scenes }) {
	const made = files.map(({ path }) => path);
	const commands = [...prepare, start, ...scenes.map(({ command }) => command)];

	return [
		...commands.flatMap((command) => madeFileIn(command, made) ?? []),
		...Object.entries(env).flatMap(([name, value]) =>
			standInsIn(name, String(value), files).map(({ path }) => path),
		),
	];
}

/** Returns whether anything after a scene uses its input. */
function isUsed({ files, env, start, scenes }, index, folder) {
	const name = posix.basename(folder);
	const later = scenes.slice(index + 1);
	const texts = [
		...later.map(({ command }) => command),
		start,
		...Object.values(env),
		...files.filter(({ path }) => !isWithin(path, folder)).map(({ text }) => text),
	];

	return later.some(({ kind }) => kind === 'ui') || texts.some((text) => String(text ?? '').includes(name));
}

/**
 * Checks that a demo shows its input, that a later scene uses it, and that none of it is a program that the agent wrote.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {Record<string, any>} data The demo's form, with its scenes as a list of objects.
 * @param {string} path Its path in the data.
 */
export function checkInputs(check, { files: added, prepare, env, start, scenes, noInput }, path) {
	const kinds = scenes.map(({ kind }) => kind);
	const demo = {
		files: (Array.isArray(added) ? added : [])
			.filter((file) => typeof file?.path === 'string')
			.map((file) => ({ ...file, path: posix.normalize(file.path) })),
		prepare: Array.isArray(prepare) ? prepare : [],
		env: env ?? {},
		start,
		scenes,
	};

	if (noInput !== undefined && kinds.includes('input')) {
		check.add(`${path}.noInput`, 'says why no input is shown, and a scene shows some; leave it out');
	} else if (noInput !== undefined) {
		check.text(noInput, `${path}.noInput`, MAX_REASON);
	} else if (kinds.includes('cli') && !kinds.some((kind) => SHOWS_MORE.includes(kind))) {
		check.add(
			`${path}.scenes`,
			'show only a terminal, so a viewer cannot see what the command works on. Start with an `input` scene that opens the file or folder of the `situation`, and give the command that input. Only for a command that reads none, give the reason in `noInput`',
		);
	}

	const programs = programsOf(demo);

	for (const [index, scene] of scenes.entries()) {
		if (scene.kind !== 'input' || typeof scene.path !== 'string') {
			continue;
		}

		const folder = posix.normalize(scene.path).replace(/\/$/, '');
		const program = programs.find((file) => isWithin(file, folder));

		if (program) {
			check.add(
				`${path}.scenes[${index}].path`,
				`holds ${program}, which the demo runs or loads, so it is not input and no viewer knows it. Keep it in another folder`,
			);
		}

		if (!isUsed(demo, index, folder)) {
			check.add(
				`${path}.scenes[${index}].path`,
				`is used by no later scene. Name \`${posix.basename(folder)}\` in the command, the variable or the stand-in that reads it, or remove the scene`,
			);
		}
	}
}
