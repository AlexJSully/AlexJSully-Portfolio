// Keeps what the agent made for a demo out of its video: every command, page and line of output on screen has to be one
// that the project has without the demo's own files.
import { posix } from 'node:path';
import { readCommandLine } from './command-line.mjs';

/** The most characters of a command that calls a function of a library. */
const MAX_CALL = 200;

/** Endings of files that hold data, which a command can take as its input. */
const DATA_FILE =
	/\.(?:jsonc?|jsonl|ndjson|csv|tsv|txt|md|ya?ml|toml|ini|env|xml|html?|css|svg|sql|log|png|jpe?g|gif|webp|pdf)$/i;

/** Programs that get a project ready, and what they are told to do for that. */
const PROJECT_TOOLS = new Set(
	'npm pnpm yarn bun make gmake just task rake cargo go dotnet gradle gradlew mvn mvnw pip poetry uv pipenv bundle composer docker docker-compose podman next nuxt astro gatsby ng react-scripts'.split(
		' ',
	),
);
const SET_UP =
	/^(?:ci|i|install|add|sync|restore|build|compile|dev|develop|start|serve|preview|watch|up|test|t|lint|format|check|seed)(?::.*)?$/;
const BEFORE_TASK = ['run', 'run-script', 'exec', 'compose'];

/** Programs that only serve pages or install packages when they are given nothing else to do. */
const ALWAYS_SET_UP = ['vite', 'serve', 'http-server', 'live-server'];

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

/**
 * Finds a file of the demo that a command line runs, or loads before the program that it runs.
 *
 * @param {unknown} command The command line.
 * @param {string[]} files Paths of the files that the demo adds.
 * @returns {string | undefined} The file. One that is only given to a program as input does not count.
 */
export function madeFileIn(command, files) {
	for (const { files: used, variables, folder } of readCommandLine(String(command ?? ''))) {
		const run = used.map((entry) => madeFileAt(entry, folder, files)).find(Boolean);
		const set = files.find((file) => !DATA_FILE.test(file) && variables.some((value) => value.includes(file)));

		if (run ?? set) {
			return run ?? set;
		}
	}

	return undefined;
}

/** Returns whether a command only gets the project ready, such as an install or a build. */
function isSetUp(command) {
	return readCommandLine(command).some(({ programs }) =>
		programs.some(({ name, words }) => {
			const task = words.find((word) => !word.startsWith('-') && !BEFORE_TASK.includes(word));

			return (
				ALWAYS_SET_UP.includes(name) ||
				(PROJECT_TOOLS.has(name) && (task ? SET_UP.test(task) : name === 'yarn'))
			);
		}),
	);
}

/** Returns the pattern of a name as a word of its own. */
const nameIn = (name) => `(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)}(?![\\w$])`;

/** Returns whether a text holds a name. */
const holdsName = (text, name) => new RegExp(nameIn(name)).test(text);

/** Returns whether code calls a function with parentheses, and does not only name or define it. */
const callsName = (code, name) =>
	new RegExp(String.raw`(?<!\b(?:function\*?|def|func|sub)\s+)${nameIn(name)}\s*\)?\s*(?:\?\.)?\(`).test(code);

/** Checks a command that holds code of its own, which is allowed only to call what the pull request changes. */
async function checkCall(check, { command, calls, shows }, path, getFile) {
	const codes = readCommandLine(command).flatMap(({ code }) => code ?? []);

	if (codes.length === 0) {
		if (calls !== undefined) {
			check.add(`${path}.calls`, 'is only for a command that holds the code of a call; leave it out');
		}

		return;
	}

	if (calls === undefined) {
		check.add(
			`${path}.command`,
			'runs code that is not in the project. Show a command of the project. Only for a library without one, call the changed function in one short line, and name that function in `calls`',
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
	const texts = await Promise.all(named.map((file) => getFile('head', file)));

	if (named.length > 0 && !texts.some((text) => text && holdsName(text, calls))) {
		check.add(`${path}.calls`, `names ${quoted(calls)}, which is in none of the files that \`shows\` names`);
	}
}

/** Returns the demo's file that the address of a page opens, or `undefined`. */
function madePageAt(address, files) {
	const { pathname } = new URL(String(address), 'http://localhost');
	const page = pathname.slice(1).replace(/\/$/, '');

	// Many projects have a front page of their own in another folder than the root.
	return page
		? files.find((file) =>
				[page, `${page}.html`, `${page}/index.html`].some((end) => `/${encodeURI(file)}`.endsWith(`/${end}`)),
			)
		: files.find((file) => file === 'index.html');
}

/** Returns the demo's files that a value names, and all that these name in turn. */
function standInsIn(value, files) {
	const found = files.filter(({ path }) => value.includes(path));
	const nameOf = (path) => posix.basename(path, posix.extname(path));

	// The loop also reaches the files that it adds.
	for (const { text } of found) {
		found.push(...files.filter((file) => !found.includes(file) && String(text).includes(`/${nameOf(file.path)}`)));
	}

	return found;
}

/**
 * Checks that nothing which the agent made for a demo is on screen in its video.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {Record<string, any>} data The demo's form.
 * @param {string} path Its path in the data.
 * @param {Pick<import('./checker.mjs').Context, 'getFile'>} context The pull request.
 */
export async function checkOnCamera(check, data, path, { getFile }) {
	const listOf = (value) => (Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : []);
	const files = listOf(data.files).filter((file) => typeof file.path === 'string');
	const made = files.map((file) => posix.normalize(file.path));
	const scenes = Array.isArray(data.scenes) ? data.scenes.map((scene) => scene ?? {}) : [];
	const hasPage = scenes.some(({ kind }) => kind === 'ui');

	for (const [index, scene] of scenes.entries()) {
		const at = `${path}.scenes[${index}]`;
		const named = made.find((file) => !DATA_FILE.test(file) && String(scene.title).includes(posix.basename(file)));

		if (named) {
			check.add(`${at}.title`, `names ${named}, which no viewer knows; say what the person does`);
		}

		if (scene.kind === 'text' && madeFileIn(scene.text, made)) {
			check.add(
				`${at}.text`,
				`tells the viewer to run ${madeFileIn(scene.text, made)}, which the project does not have`,
			);
		}

		if (scene.kind === 'ui' && /^\/(?!\/)/.test(scene.path) && URL.canParse(scene.path, 'http://localhost')) {
			const page = madePageAt(scene.path, made);

			if (page) {
				check.add(
					`${at}.path`,
					`opens ${page}, a page that is not in the project. Show a page of the project, served by \`start\` when it needs another server, or leave the scene out`,
				);
			}
		}

		if (scene.kind !== 'cli' || typeof scene.command !== 'string') {
			continue;
		}

		const file = madeFileIn(scene.command, made);

		if (file) {
			check.add(
				`${at}.command`,
				`runs ${file}, which is not in the project, so no viewer knows what it is. Show a command that a user of the project types. Run what only gets the demo ready in \`prepare\`, load a stand-in through \`env\`, and leave the scene out when neither works`,
			);
		} else {
			await checkCall(check, scene, at, getFile);
		}

		if (hasPage && isSetUp(scene.command)) {
			check.add(
				`${at}.command`,
				'only gets the project ready, and a demo of a page starts on that page. Move it to `prepare`, or take it out. When that command is what the pull request changes, show it in a demo without a `ui` scene',
			);
		}
	}

	for (const [name, value] of Object.entries(data.env ?? {})) {
		for (const file of standInsIn(String(value), files).filter(({ text }) => PRINTS.test(text))) {
			check.add(
				`${path}.env.${name}`,
				`loads ${file.path}, which writes to the terminal. A stand-in only gives input, so that every line on screen comes from the project`,
			);
		}
	}

	const server = madeFileIn(data.start, made);

	if (server) {
		check.add(
			`${path}.start`,
			`runs ${server}, which is not in the project; serve the page with what the project has`,
		);
	}
}
