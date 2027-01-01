// Works out, from a commit's file list, how to install, build and serve the application a pull
// request changes. Whoever fills in the data can replace any of it.
import { posix } from 'node:path';
import { OUTWARD_COMMAND } from '../core/text/guard.mjs';

/** Lockfiles that name a package manager, with the install command that changes no lockfile and runs no package's scripts. */
const PACKAGE_MANAGERS = [
	{ lockfile: 'package-lock.json', name: 'npm', install: 'npm ci --ignore-scripts --no-audit --no-fund' },
	{ lockfile: 'npm-shrinkwrap.json', name: 'npm', install: 'npm ci --ignore-scripts --no-audit --no-fund' },
	{ lockfile: 'pnpm-lock.yaml', name: 'pnpm', install: 'pnpm install --frozen-lockfile --ignore-scripts' },
	{ lockfile: 'yarn.lock', name: 'yarn', install: 'yarn install --frozen-lockfile --ignore-scripts' },
	{ lockfile: 'bun.lock', name: 'bun', install: 'bun install --frozen-lockfile --ignore-scripts' },
	{ lockfile: 'bun.lockb', name: 'bun', install: 'bun install --frozen-lockfile --ignore-scripts' },
];

/** Yarn 2 and later have a settings file or a lockfile of their own, and spell the same install differently. */
const MODERN_YARN = {
	settings: '.yarnrc.yml',
	version: /^yarn@(?:[2-9]|\d{2})/,
	lock: /^__metadata:/m,
	install: 'yarn install --immutable --mode=skip-build',
};

/** Scripts that serve a page, preferring one that serves the built output. */
const SERVE_SCRIPTS = ['start', 'preview', 'serve', 'dev'];

/** Programs and file names in a script that show it serves a page. */
export const SERVER_COMMAND =
	/(?:^|[\s/])(?:next|nuxt|nuxi|vite|vinxi|astro|gatsby|remix|remix-serve|react-router(?:-serve)?|react-scripts|vue-cli-service|webpack-dev-server|parcel|serve|http-server|live-server|browser-sync|storybook|start-storybook|eleventy|docusaurus|vitepress|vuepress|rsbuild|wrangler|sirv|ng|ember|quasar|expo)(?=\s|$)|\bwebpack\s+serve\b|--serve\b|\bserver?(?:\.[cm]?[jt]s\b|\/)/;

/** Subcommands of those programs that end without serving. */
const NOT_SERVING =
	/\b(?:next|nuxt|nuxi|vite|astro|gatsby|react-scripts|parcel|rsbuild)\s+(?:build|lint|test|check)\b/g;

/** A program that runs the scripts of a `package.json`. */
const RUNNER = String.raw`(?<![\w-])(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?(?:@[\w.^~-]+)?(?![\w.-])|node\s(?:[^;&|()\n]*\s)?--run(?![\w-]))`;
const RUNNER_CALL = new RegExp(`^${RUNNER}(.*)$`, 's');

/** Where one command of a line ends and the next can start. */
const COMMAND_END = new RegExp(`[;&|()\\n]+|(?=${RUNNER})`);

/** The arguments that a script gets, which name no script. */
const SCRIPT_ARGUMENTS = /(\srun(?:-script)?\s+(?!-)\S.*?)\s--\s.*$/s;

/** What makes a runner look for a script in another folder than the one it runs in. */
const ELSEWHERE =
	/(?:^|\s)(?:--(?:workspaces?|prefix|dir|cwd|filter|filter-prod|recursive)(?![\w-])|-(?:ws|[wCFr])(?![\w-])|workspaces?(?=\s))/;
const CHANGES_FOLDER = /(?:^|[\s;&|(])(?:cd|pushd)\s/;

/** Names of an install, the project's own scripts that it runs, and short names of commands that run scripts. */
const INSTALLS = ['install', 'ci', 'i', 'add', 'clean-install'];
const INSTALL_HOOKS = ['install', 'prepublish', 'prepare'];
const SHORT_NAMES = new Map([
	['t', ['test']],
	['tst', ['test']],
	['it', ['install', 'test']],
	['install-test', ['install', 'test']],
	['cit', ['ci', 'test']],
	['restart', ['stop', 'start']],
]);

/** Packages that a project depends on to answer requests. */
const SERVER_PACKAGES = [
	'express',
	'fastify',
	'koa',
	'hono',
	'polka',
	'restify',
	'@hapi/hapi',
	'@nestjs/core',
	'@adonisjs/core',
	'@sveltejs/adapter-node',
];

/** The settings of a repository without an application, which is unpacked to run its commands. */
const NO_APP = {
	kind: 'none',
	dir: '',
	installDir: '',
	install: null,
	build: null,
	start: null,
	outputDir: null,
	path: '/',
	env: {},
};

/** Files that mark the root of a project in other languages. */
export const PROJECT_FILE =
	/^(?:go\.mod|Cargo\.toml|pyproject\.toml|setup\.py|requirements\.txt|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json|Package\.swift|mix\.exs|pubspec\.yaml|CMakeLists\.txt|Makefile|.+\.(?:csproj|fsproj|sln))$/;

/**
 * How to run one application. `dir` and `installDir` are relative to the repository root. Every command runs in `dir`
 * except `install`, which runs in `installDir`.
 *
 * @typedef {object} App
 * @property {'node' | 'static' | 'none'} kind A Node.js project, plain files, or neither.
 * @property {string} dir Folder of the application.
 * @property {string} installDir Folder holding the lockfile.
 * @property {string | null} install Command that installs dependencies.
 * @property {string | null} build Command that builds.
 * @property {string | null} start Command that serves; `{port}` becomes the port, which `PORT` also holds.
 * @property {string | null} [unproven] Command that is never run, because nothing shows that it serves a page.
 * @property {string | null} [refused] Build that is never run, because it acts outside this computer.
 * @property {boolean} [isWebExtension] Whether it is an extension that VS Code can run in a browser, with the tool for it.
 * @property {string | null} outputDir Folder of built files, inside `dir`, when it is not a usual one.
 * @property {boolean} [isServed] Whether these scripts serve `outputDir`, or `dir` where a commit has none.
 * @property {boolean} [singlePage] Whether the first page of a served folder answers every address without a file, as the host of
 *     a single-page application does.
 * @property {string} path Address of the first page on its site, such as `/`.
 * @property {Record<string, string>} env Extra environment variables, holding fake values only.
 */

/**
 * Completes how to run the application with what the data file gives.
 *
 * @param {App | null} detected What {@link detectApp} found.
 * @param {Partial<App> & { serve?: string }} [given] Values that replace it. `serve` names a folder of built files that
 *     these scripts serve themselves, in place of a command. A commit without that folder is served from `dir`.
 * @returns {App} Every setting. Without a detected application, commands install where they run.
 */
export function completeApp(detected, { serve, ...given } = {}) {
	const app = { ...NO_APP, installDir: detected?.installDir ?? given.dir ?? '', ...detected, ...given };

	return serve === undefined ? app : { ...app, start: null, outputDir: serve || null, isServed: true };
}

/**
 * Finds the project, in any language, that most of the changed files belong to.
 *
 * @param {{ paths: string[], changed: string[] }} input Every file of the head commit, and the changed ones.
 * @returns {{ dir: string, file: string } | null} Its folder and the file that marks it.
 */
export function findProject({ paths, changed }) {
	const marks = new Map(
		paths.filter((path) => PROJECT_FILE.test(posix.basename(path))).map((path) => [folderOf(path), path]),
	);
	const folders = changed.flatMap((path) => foldersAbove(folderOf(path)).find((dir) => marks.has(dir)) ?? []);
	const counts = Object.entries(Object.groupBy(folders, (dir) => dir)).sort((a, b) => b[1].length - a[1].length);

	return counts.length > 0 ? { dir: counts[0][0], file: posix.basename(marks.get(counts[0][0])) } : null;
}

/** Returns the folder of a path, which is `''` at the root. */
export function folderOf(path) {
	const folder = posix.dirname(path);

	return folder === '.' ? '' : folder;
}

/** Returns a folder and each folder above it, up to the root, which is `''`. */
export function foldersAbove(folder) {
	const folders = [folder];

	while (folders.at(-1) !== '') {
		folders.push(folderOf(folders.at(-1)));
	}

	return folders;
}

/**
 * Finds the application that most of the changed files belong to.
 *
 * @param {object} input
 * @param {string[]} input.paths Every file of the head commit.
 * @param {string[]} input.changed Changed files, those that can affect a page first.
 * @param {(path: string) => Promise<string | null>} input.readFile Reads a file of the head commit.
 * @returns {Promise<App | null>} The application, or `null` when there is nothing to serve or build.
 */
export async function detectApp({ paths, changed, readFile }) {
	const present = new Set(paths);
	const candidates = new Map();

	for (const path of changed) {
		const folder = foldersAbove(folderOf(path)).find((dir) => present.has(posix.join(dir, 'package.json')));

		if (folder !== undefined) {
			candidates.set(folder, (candidates.get(folder) ?? 0) + 1);
		}
	}

	const ranked = [...candidates].sort((a, b) => b[1] - a[1]).map(([folder]) => folder);

	for (const dir of [...new Set([...ranked, ''])]) {
		const app = present.has(posix.join(dir, 'package.json')) ? await nodeApp(dir, present, readFile) : null;

		if (app) {
			return app;
		}
	}

	return staticApp(changed, present);
}

/**
 * Splits a line into its commands. Every word after a program that runs scripts can name one, because the options
 * before the name differ between programs and can take a value.
 *
 * @returns {{ text: string, names: string[], isElsewhere: boolean }[]} The commands, with the scripts each can run.
 */
function splitCommands(line) {
	const changesFolder = CHANGES_FOLDER.test(line);

	return line
		.replaceAll('\\\n', ' ')
		.split(COMMAND_END)
		.map((text) => {
			const call = RUNNER_CALL.exec(text)?.[1].replace(SCRIPT_ARGUMENTS, '$1');

			if (call === undefined) {
				return { text, names: [], isElsewhere: false };
			}

			const words = call
				.replace(/["'`]/g, '')
				.split(/[\s=]+/)
				.filter((word) => word && !word.startsWith('-'));
			const hooks = call.includes('--ignore-scripts') ? [] : INSTALL_HOOKS;
			const names = (words.length > 0 ? words : ['install'])
				.flatMap((word) => [word, ...(SHORT_NAMES.get(word) ?? [])])
				.flatMap((word) => (INSTALLS.includes(word) ? hooks : word));

			return { text, names, isElsewhere: changesFolder || ELSEWHERE.test(call) };
		});
}

/**
 * Finds a script that a line would run and that acts outside this computer, also through its hooks or the scripts it
 * runs. Reads the other projects only for a command that can run a script of theirs.
 */
function findOutward(line, project, others, seen = new Map()) {
	const isOutward = (name, scripts) =>
		[`pre${name}`, name, `post${name}`]
			.map((script) => (Object.hasOwn(scripts, script) ? scripts[script] : ''))
			.some((text) => OUTWARD_COMMAND.test(text) || findOutward(text, scripts, others, seen) !== null);

	for (const { names, isElsewhere } of splitCommands(line)) {
		for (const scripts of isElsewhere ? [project, ...others()] : [project]) {
			const done = seen.get(scripts) ?? new Set();

			seen.set(scripts, done);

			for (const name of names) {
				if (!done.has(name)) {
					done.add(name);

					if (isOutward(name, scripts)) {
						return name;
					}
				}
			}
		}
	}

	return null;
}

/**
 * Finds a script of the project that a command would run and that acts outside this computer. An install also runs
 * the project's own hooks, unless it is told not to.
 *
 * @param {string} command Command line.
 * @param {string | null} manifest Text of the `package.json` where it runs, or `null` when there is none.
 * @param {() => string[]} [readOthers] Reads every other `package.json`, for a command that runs scripts elsewhere.
 * @returns {string | null} Name of the script, or `null` when there is none.
 */
export function outwardScript(command, manifest, readOthers = () => []) {
	const scriptsOf = (text) => parseManifest(text).scripts ?? {};
	let others;

	return findOutward(command, scriptsOf(manifest), () => (others ??= readOthers().map(scriptsOf)));
}

/** Returns whether a script of the project acts outside this computer. */
function actsOutside(name, scripts) {
	return findOutward(`npm run ${name}`, scripts, () => []) !== null;
}

/** Returns whether a script serves a page, following the scripts it runs. A tool's own `start` can act for real. */
function servesPages(name, scripts, dependencies, seen = []) {
	const commands = splitCommands((scripts[name] ?? '').replace(NOT_SERVING, '')).map(({ text, names }) => ({
		text,
		called: names.filter((script) => Object.hasOwn(scripts, script)),
	}));
	const text = commands.map((command) => (command.called.length > 0 ? '' : command.text)).join(' ; ');

	return (
		SERVER_COMMAND.test(text) ||
		SERVER_PACKAGES.some((name) => Object.hasOwn(dependencies, name)) ||
		commands
			.flatMap(({ called }) => called)
			.some(
				(script) =>
					!seen.includes(script) && servesPages(script, scripts, dependencies, [...seen, name, script]),
			)
	);
}

/** Reads a `package.json`. One that is not valid JSON, as a test fixture can be, describes no application. */
export function parseManifest(text) {
	try {
		return JSON.parse(text ?? '{}') ?? {};
	} catch (error) {
		if (error instanceof SyntaxError) {
			return {};
		}

		throw error;
	}
}

/** Returns whether a project is an extension of VS Code that has a web version, and depends on the tool that opens it. */
function isWebExtension({ engines, browser, dependencies, devDependencies }) {
	const needed = { ...dependencies, ...devDependencies };

	return Boolean(engines?.vscode && browser) && Object.hasOwn(needed, '@vscode/test-web');
}

/**
 * Returns the install command and the name of the package manager whose lockfile is in a folder. Among several, it is the
 * one that `packageManager` of a `package.json` names.
 */
async function findManager(folder, manifest, present, readFile) {
	const root = parseManifest(await readFile(posix.join(folder, 'package.json')));
	const named = String(root.packageManager ?? manifest.packageManager ?? '');
	const locked = PACKAGE_MANAGERS.filter(({ lockfile }) => present.has(posix.join(folder, lockfile)));
	const manager = locked.find(({ name }) => named.startsWith(`${name}@`)) ?? locked[0];
	const isModernYarn =
		manager.name === 'yarn' &&
		(present.has(posix.join(folder, MODERN_YARN.settings)) ||
			MODERN_YARN.version.test(named) ||
			MODERN_YARN.lock.test((await readFile(posix.join(folder, manager.lockfile))) ?? ''));

	return isModernYarn ? { ...manager, install: MODERN_YARN.install } : manager;
}

/** Describes the Node.js project in `dir`, or returns null when it has nothing to serve or build. */
async function nodeApp(dir, present, readFile) {
	const manifest = parseManifest(await readFile(posix.join(dir, 'package.json')));
	const scripts = manifest.scripts ?? {};
	const named = SERVE_SCRIPTS.filter((name) => scripts[name]);
	const serve = named.find(
		(name) => servesPages(name, scripts, manifest.dependencies ?? {}) && !actsOutside(name, scripts),
	);

	if (named.length === 0 && !scripts.build && !isWebExtension(manifest)) {
		return null;
	}

	const folders = foldersAbove(dir);
	const installDir = folders.find((folder) =>
		PACKAGE_MANAGERS.some(({ lockfile }) => present.has(posix.join(folder, lockfile))),
	);
	const manager = installDir === undefined ? null : await findManager(installDir, manifest, present, readFile);
	const hasPackages = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).length > 0;
	const runner = `${manager?.name ?? 'npm'} run`;
	const build = scripts.build && serve !== 'dev' ? `${runner} build` : null;
	const isRefused = build !== null && actsOutside('build', scripts);
	let install = manager?.install ?? null;

	if (!manager && hasPackages) {
		install = 'npm install --ignore-scripts --no-audit --no-fund --no-package-lock';
	}

	return {
		...NO_APP,
		kind: 'node',
		dir,
		installDir: installDir ?? dir,
		install,
		build: isRefused ? null : build,
		start: serve ? `${runner} ${serve}` : null,
		refused: isRefused ? build : null,
		unproven: !serve && named.length > 0 ? `${runner} ${named[0]}` : null,
		...(isWebExtension(manifest) ? { isWebExtension: true } : {}),
	};
}

/** Describes the folder of a changed HTML page, or of the nearest `index.html`, as plain files to serve. */
function staticApp(changed, present) {
	const page =
		changed.find((path) => /\.html?$/.test(path) && present.has(path)) ??
		changed
			.flatMap((path) => foldersAbove(folderOf(path)))
			.map((folder) => posix.join(folder, 'index.html'))
			.find((path) => present.has(path));

	if (!page) {
		return null;
	}

	const file = posix.basename(page);

	return { ...NO_APP, kind: 'static', dir: folderOf(page), path: file === 'index.html' ? '/' : `/${file}` };
}
