// Keeps what the agent made for a demo out of its video: every command, page and line of output on screen has to be one
// that the project has without the demo's own files.
import { posix } from 'node:path';
import { escapePattern } from '../../core/text/guard.mjs';
import { SERVER_COMMAND } from '../../project/detect-app.mjs';
import { readCommandLine } from './command-line.mjs';

/** The most characters of a command that a viewer can read. */
export const MAX_COMMAND = 120;

/** The most characters of a command that calls a function of a library. */
export const MAX_CALL = 200;

/** Endings of files that hold data, which a command can take as its input. */
const DATA_FILE =
	/\.(?:jsonc?|jsonl|ndjson|csv|tsv|txt|md|ya?ml|toml|ini|env|xml|html?|css|svg|sql|log|png|jpe?g|gif|webp|pdf)$/i;

/** Programs that get a project ready beside those that serve it, and what they are told to do for that. */
const PROJECT_TOOLS = new Set(
	'npm pnpm yarn bun make gmake just task rake cargo go dotnet gradle gradlew mvn mvnw pip poetry uv pipenv bundle composer docker docker-compose podman'.split(
		' ',
	),
);
const SET_UP =
	/^(?:ci|i|install|add|sync|restore|build|compile|dev|develop|start|serve|preview|watch|up|test|t|lint|format|check|seed)(?::.*)?$/;

/** Programs that count as getting a project ready, whatever they are told to do. */
const ALWAYS_SET_UP = ['vite', 'serve', 'http-server', 'live-server'];

/** The files that hold the tasks of a program, and the option that names another folder to find them in. */
const PACKAGE_TASKS = { files: ['package.json'], folder: /^(?:--prefix|--dir|--cwd|-C)$/ };
const MAKE_TASKS = { files: ['GNUmakefile', 'makefile', 'Makefile'], folder: /^(?:-C|--directory)$/ };
const TASK_FILES = new Map([
	...['npm', 'pnpm', 'yarn', 'bun'].map((name) => [name, PACKAGE_TASKS]),
	...['make', 'gmake'].map((name) => [name, MAKE_TASKS]),
	['just', { files: ['justfile', 'Justfile', '.justfile'], folder: /^(?:-d|--working-directory)$/ }],
	['task', { files: ['Taskfile.yml', 'Taskfile.yaml'], folder: /^(?:-d|--dir)$/ }],
	['rake', { files: ['Rakefile', 'rakefile'], folder: /^(?:-C|--directory)$/ }],
]);

/** What a package manager does without a script of the project. */
const NO_SCRIPT = /^(?:i|ci|install|add|remove|exec|x|dlx|create|init|link|pack|ls|list|view|pkg|update|up)$/;

/** Folders whose files a server gives out under their own names. */
const SERVED_FOLDER = /(?:^|\/)(?:public|static|www|out|dist|build|_site)$/;

/** Variables that name folders to load code from, such as `PYTHONPATH`. */
const CODE_FOLDERS = /(?:PATH|LIB)$/;

/** Code that writes to the terminal, in the languages a stand-in is written in. */
const PRINTS =
	/\bconsole\.(?:log|info|warn|error|debug|table|dir)\b|\bstd(?:out|err)\.write\b|\bprint(?:f|ln)?\s*\(|\bfmt\.F?[Pp]rint|\bSystem\.(?:out|err)\b|^\s*(?:puts|echo|printf|print)\s/m;

const quoted = (text) => `\`${text}\``;

/** Returns the demo's file that a word of a command names, or `undefined`. */
function madeFileAt({ word, isFile }, folder, files) {
	if (!word || !(isFile || word.includes('/'))) {
		return undefined;
	}

	const path = posix.join(folder, word).replace(/\/$/, '');
	const isCode = (file) => !DATA_FILE.test(file);

	return files.find(
		(file) =>
			file === path ||
			(isCode(file) &&
				(file.slice(0, -posix.extname(file).length || undefined) === path ||
					(path !== '.' && posix.dirname(file) === path))),
	);
}

/** Returns the demo's file that holds the task which a command names, such as its `Makefile`, or `undefined`. */
function madeTasksOf({ name, words }, folder, files) {
	const tasks = TASK_FILES.get(name);

	if (!tasks) {
		return undefined;
	}

	const options = words.flatMap((word) => word.split(/=(.*)/s).filter(Boolean));
	const at = options.findIndex((word) => tasks.folder.test(word));
	const [, elsewhere = ''] = at === -1 ? [] : options.splice(at, 2);
	const task = options.find((word) => !word.startsWith('-')) ?? 'install';

	if (tasks === PACKAGE_TASKS && NO_SCRIPT.test(task)) {
		return undefined;
	}

	const root = posix.join(folder, elsewhere);

	return files.find((file) => tasks.files.some((held) => file === posix.join(root, held)));
}

/**
 * Finds a file of the demo that a command line runs, or loads before the program that it runs. One that is only given to
 * a program as input does not count.
 *
 * @param {unknown} command The command line.
 * @param {string[]} files Paths of the demo's files.
 * @returns {string | undefined} The first one, or `undefined`.
 */
export function madeFileIn(command, files) {
	for (const { programs, files: used, variables, folder } of readCommandLine(String(command ?? ''))) {
		const file =
			used.map((entry) => madeFileAt(entry, folder, files)).find(Boolean) ??
			programs.map((program) => madeTasksOf(program, folder, files)).find(Boolean) ??
			files.find((path) => !DATA_FILE.test(path) && variables.some((value) => value.includes(path)));

		if (file) {
			return file;
		}
	}

	return undefined;
}

/** Returns whether a part of a command gets the project ready, such as an install or a build. */
function isSetUp(command) {
	return readCommandLine(command).some(({ programs }) =>
		programs.some(({ name, words }, index) => {
			// What a package manager runs is a program of its own here, after the options with a value.
			const task = programs[index + 1]?.name ?? words.find((word) => !/^-|^compose$/.test(word));

			return (
				ALWAYS_SET_UP.includes(name) ||
				((PROJECT_TOOLS.has(name) || SERVER_COMMAND.test(name)) && (task ? SET_UP.test(task) : name === 'yarn'))
			);
		}),
	);
}

/** Returns the pattern of a name as a word of its own. */
const nameIn = (name) => `(?<![\\w$])${escapePattern(name)}(?![\\w$])`;

/** Returns whether a text holds a name. */
const holdsName = (text, name) => new RegExp(nameIn(name)).test(text);

/** Returns whether code calls a function with parentheses, and does not only name or define it. */
const callsName = (code, name) =>
	new RegExp(String.raw`(?<!\b(?:function\*?|def|func|sub)\s+)${nameIn(name)}\s*\)?\s*(?:\?\.)?\(`).test(code);

/** Checks a command that holds code of its own, which is allowed only to call what leads to the change. */
async function checkCall(check, { command, calls, callsIn, shows }, path, getFile) {
	const codes = readCommandLine(command).flatMap(({ code }) => code ?? []);

	if (codes.length === 0) {
		for (const [field, value] of Object.entries({ calls, callsIn })) {
			if (value !== undefined) {
				check.add(`${path}.${field}`, 'is only for a command that holds the code of a call; leave it out');
			}
		}

		return;
	}

	if (calls === undefined) {
		check.add(
			`${path}.command`,
			'runs code that is not in the project. Show a command of the project. Only for a library without one, call the function that leads to the change in one short line, and name that function in `calls`',
		);

		return;
	}

	if (command.length > MAX_CALL) {
		check.add(
			`${path}.command`,
			`is ${command.length} characters, and one that calls a function has up to ${MAX_CALL}`,
		);
	}

	if (!check.text(calls, `${path}.calls`, 100)) {
		return;
	}

	if (!codes.every((code) => callsName(code, calls))) {
		check.add(`${path}.calls`, `names ${quoted(calls)}, which the command does not call`);
	}

	const named = Array.isArray(shows?.files) ? shows.files.filter((file) => typeof file === 'string') : [];

	if (callsIn !== undefined) {
		if (!check.text(callsIn, `${path}.callsIn`, 300)) {
			return;
		}

		if ((await getFile('head', callsIn)) === null) {
			check.add(`${path}.callsIn`, `${callsIn} is not in the head commit`);

			return;
		}

		named.push(callsIn);
	}

	const texts = await Promise.all(named.map((file) => getFile('head', file)));

	if (named.length > 0 && !texts.some((text) => text && holdsName(text, calls))) {
		check.add(
			`${path}.calls`,
			`names ${quoted(calls)}, which is in none of the files that \`shows\` and \`callsIn\` name`,
		);
	}
}

/** Returns the demo's file that the address of a page opens, or `undefined`. */
function madePageAt(address, files, start) {
	const page = new URL(address, 'http://localhost').pathname.slice(1).replace(/\/$/, '');
	const ends = page ? [page, `${page}.html`, `${page}/index.html`] : ['index.html'];
	const named = String(start ?? '')
		.split(/[\s=:'"]+/)
		.map((word) => posix.normalize(word).replace(/\/$/, ''));

	return files.find((file) =>
		ends.some((end) => {
			const path = `/${encodeURI(file)}`;

			if (!path.endsWith(`/${end}`)) {
				return false;
			}

			const folder = path.slice(1, -end.length - 1);

			// Many projects have a front page, and an address without an ending, of their own beside such a file.
			return (
				folder === '' ||
				named.includes(decodeURI(folder)) ||
				(page !== '' && (posix.extname(page) !== '' || SERVED_FOLDER.test(folder)))
			);
		}),
	);
}

/**
 * Returns the demo's programs that a variable names or finds in a folder, and all that these load in turn.
 *
 * @param {string} name Name of the variable.
 * @param {string} value Its value.
 * @param {{ path: string, text: string }[]} files The demo's files.
 * @returns {{ path: string, text: string }[]} The programs. Files that only hold data are left out.
 */
export function standInsIn(name, value, files) {
	const folders = CODE_FOLDERS.test(name) ? value.split(/[:;]/).map((folder) => posix.join(folder, '.')) : [];
	const found = files.filter(({ path }) => value.includes(path) || folders.includes(posix.dirname(path)));

	// The loop also reaches the files that it adds.
	for (const { path, text } of found) {
		const loads = (file) => {
			const module = posix.basename(file, posix.extname(file));
			const isImported =
				path.endsWith('.py') &&
				new RegExp(String.raw`^\s*(?:from|import)\s[^\n]*${nameIn(module)}`, 'm').test(text);

			return isImported || String(text).includes(`/${module}`);
		};

		found.push(...files.filter((file) => !found.includes(file) && loads(file.path)));
	}

	return found.filter(({ path }) => !DATA_FILE.test(path));
}

/** Checks what one scene has on screen. */
async function checkScene(check, scene, at, { made, hasPage, start, getFile }) {
	const { kind, title, text, path, command } = scene;
	const named = made.find((file) => !DATA_FILE.test(file) && String(title).includes(posix.basename(file)));

	if (named) {
		check.add(`${at}.title`, `names ${named}, which no viewer knows; say what the person does`);
	}

	const told = kind === 'text' && madeFileIn(text, made);

	if (told) {
		check.add(`${at}.text`, `tells the viewer to run ${told}, which the project does not have`);
	}

	const isAddress = kind === 'ui' && /^\/(?!\/)/.test(path) && URL.canParse(path, 'http://localhost');
	const page = isAddress && madePageAt(path, made, start);

	if (page) {
		check.add(
			`${at}.path`,
			`opens ${page}, a page that is not in the project. Show a page of the project, served by \`start\` when it needs another server, or leave the scene out. Give the file another name when it is only input`,
		);
	}

	if (kind !== 'cli' || typeof command !== 'string') {
		return;
	}

	const file = madeFileIn(command, made);

	if (file) {
		check.add(
			`${at}.command`,
			`runs ${file}, which is not in the project, so no viewer knows what it is. Show a command that a user of the project types. Run what only gets the demo ready in \`prepare\`, load a stand-in through \`env\`, and leave the scene out when neither works`,
		);
	} else {
		await checkCall(check, scene, at, getFile);
	}

	if (scene.calls === undefined && command.length > MAX_COMMAND) {
		check.add(
			`${at}.command`,
			`is ${command.length} characters, and a viewer can read up to ${MAX_COMMAND}. Let the project's own output speak instead of taking it apart, and put what it needs in \`env\` or a file`,
		);
	}

	if (hasPage && isSetUp(command)) {
		check.add(
			`${at}.command`,
			'only gets the project ready, and a demo of a page starts on that page. Move it to `prepare`, or take it out. When that command is what the pull request changes, show it in a demo without a `ui` scene',
		);
	}
}

/** Checks that no stand-in writes a line on screen. */
function checkStandIns(check, env, files, path) {
	for (const [name, value] of Object.entries(env ?? {})) {
		for (const file of standInsIn(name, String(value), files).filter(({ text }) => PRINTS.test(text))) {
			check.add(
				`${path}.env.${name}`,
				`loads ${file.path}, which writes to the terminal. A stand-in only gives input, so that every line on screen comes from the project`,
			);
		}
	}
}

/**
 * Checks that nothing which the agent made for a demo is on screen in its video.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {Record<string, any>} data The demo's form, with its scenes as a list of objects.
 * @param {string} path Its path in the data.
 * @param {Pick<import('./checker.mjs').Context, 'getFile'>} context The pull request.
 */
export async function checkOnCamera(check, { files: added, scenes, env, start }, path, { getFile }) {
	const files = (Array.isArray(added) ? added : [])
		.filter((file) => typeof file?.path === 'string')
		.map((file) => ({ ...file, path: posix.normalize(file.path) }));
	const made = files.map((file) => file.path);
	const hasPage = scenes.some(({ kind }) => kind === 'ui');

	for (const [index, scene] of scenes.entries()) {
		await checkScene(check, scene, `${path}.scenes[${index}]`, { made, hasPage, start, getFile });
	}

	checkStandIns(check, env, files, path);

	const server = madeFileIn(start, made);

	if (server) {
		check.add(
			`${path}.start`,
			`runs ${server}, which is not in the project; serve the page with what the project has`,
		);
	}
}
