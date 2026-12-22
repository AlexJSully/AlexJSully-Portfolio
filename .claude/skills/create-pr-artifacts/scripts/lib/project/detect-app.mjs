// Works out, from a commit's file list, how to install, build and serve the application a pull
// request changes. Whoever fills in the data can replace any of it.
import { posix } from 'node:path';
import { OUTWARD_COMMAND } from '../core/guard.mjs';

/** Lockfiles that name a package manager, with the install command that changes no lockfile and runs no package's scripts. */
const PACKAGE_MANAGERS = [
	{ lockfile: 'package-lock.json', name: 'npm', install: 'npm ci --ignore-scripts --no-audit --no-fund' },
	{ lockfile: 'npm-shrinkwrap.json', name: 'npm', install: 'npm ci --ignore-scripts --no-audit --no-fund' },
	{ lockfile: 'pnpm-lock.yaml', name: 'pnpm', install: 'pnpm install --frozen-lockfile --ignore-scripts' },
	{ lockfile: 'yarn.lock', name: 'yarn', install: 'yarn install --frozen-lockfile --ignore-scripts' },
	{ lockfile: 'bun.lock', name: 'bun', install: 'bun install --frozen-lockfile --ignore-scripts' },
	{ lockfile: 'bun.lockb', name: 'bun', install: 'bun install --frozen-lockfile --ignore-scripts' },
];

/** Yarn 2 and later keep their settings in this file and spell the same install differently. */
const MODERN_YARN = { settings: '.yarnrc.yml', install: 'yarn install --immutable --mode=skip-build' };

/** Scripts that serve a page, preferring one that serves the built output. */
const SERVE_SCRIPTS = ['start', 'preview', 'serve', 'dev'];

/** Programs and file names in a script that show it serves a page. */
const SERVER_COMMAND =
	/(?:^|[\s/])(?:next|nuxt|nuxi|vite|vinxi|astro|gatsby|remix|remix-serve|react-router(?:-serve)?|react-scripts|vue-cli-service|webpack-dev-server|parcel|serve|http-server|live-server|browser-sync|storybook|start-storybook|eleventy|docusaurus|vitepress|vuepress|rsbuild|wrangler|sirv|ng|ember|quasar|expo)(?=\s|$)|\bwebpack\s+serve\b|--serve\b|\bserver?(?:\.[cm]?[jt]s\b|\/)/;

/** Subcommands of those programs that end without serving. */
const NOT_SERVING =
	/\b(?:next|nuxt|nuxi|vite|astro|gatsby|react-scripts|parcel|rsbuild)\s+(?:build|lint|test|check)\b/g;

/** A script of the same project that a script runs. */
const CALLED_SCRIPT = /\b(?:npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+)?(?:--?[\w-]+\s+)*([\w:.-]+)/g;

/** The names of an install, and the project's own scripts that it runs. */
const INSTALLS = ['install', 'ci', 'i'];
const INSTALL_HOOKS = ['install', 'prepublish', 'prepare'];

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
const PROJECT_FILE =
	/^(?:go\.mod|Cargo\.toml|pyproject\.toml|setup\.py|requirements\.txt|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json|Package\.swift|mix\.exs|pubspec\.yaml|CMakeLists\.txt|Makefile|.+\.(?:csproj|fsproj|sln))$/;

/**
 * How to run one application. Every path is relative to the repository root, and every command runs
 * in `dir` except `install`, which runs in `installDir`.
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
 * @property {string | null} outputDir Folder of built files, inside `dir`, when it is not a usual one.
 * @property {string} path Address of the first page.
 * @property {Record<string, string>} env Extra environment variables, holding fake values only.
 */

/**
 * Completes how to run the application with what the data file gives.
 *
 * @param {App | null} detected What {@link detectApp} found.
 * @param {Partial<App>} [given] Values that replace it.
 * @returns {App} Every setting. Without a detected application, commands install where they run.
 */
export function completeApp(detected, given = {}) {
	return { ...NO_APP, installDir: detected?.installDir ?? given.dir ?? '', ...detected, ...given };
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
function folderOf(path) {
	const folder = posix.dirname(path);

	return folder === '.' ? '' : folder;
}

/** Returns a folder and each folder above it, up to the root, which is `''`. */
function foldersAbove(folder) {
	const folders = [folder === '.' ? '' : folder];

	while (folders.at(-1) !== '') {
		const parent = posix.dirname(folders.at(-1));

		folders.push(parent === '.' ? '' : parent);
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
 * @returns {Promise<App | null>} The application, or `null` when nothing can be served.
 */
export async function detectApp({ paths, changed, readFile }) {
	const present = new Set(paths);
	const candidates = new Map();

	for (const path of changed) {
		const folder = foldersAbove(posix.dirname(path)).find((dir) => present.has(posix.join(dir, 'package.json')));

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

/** Returns whether a script, a hook around it, or a script it runs acts outside this computer. */
function actsOutside(name, scripts, seen = new Set()) {
	if (seen.has(name)) {
		return false;
	}

	seen.add(name);

	return [`pre${name}`, name, `post${name}`]
		.map((script) => scripts[script] ?? '')
		.some(
			(text) =>
				OUTWARD_COMMAND.test(text) ||
				[...text.matchAll(CALLED_SCRIPT)].some(([, script]) => actsOutside(script, scripts, seen)),
		);
}

/**
 * Finds a script of the project that a command would run and that acts outside this computer. An install also runs
 * the project's own hooks, unless it is told not to.
 *
 * @param {string} command Command line.
 * @param {string | null} manifest Text of the `package.json` where it runs, or `null` when there is none.
 * @returns {string | null} Name of the script, or `null` when there is none.
 */
export function outwardScript(command, manifest) {
	const scripts = parseManifest(manifest).scripts ?? {};
	const hooks = command.includes('--ignore-scripts') ? [] : INSTALL_HOOKS;
	const names = [...command.matchAll(CALLED_SCRIPT)].flatMap(([, name]) => (INSTALLS.includes(name) ? hooks : name));

	return names.find((name) => actsOutside(name, scripts)) ?? null;
}

/** Returns whether a script serves a page, following the scripts it runs. A tool's own `start` can act for real. */
function servesPages(name, scripts, dependencies, seen = []) {
	const called = [];
	const text = (scripts[name] ?? '').replace(NOT_SERVING, '').replace(CALLED_SCRIPT, (call, script) => {
		if (!scripts[script]) {
			return call;
		}

		called.push(script);

		return '';
	});

	return (
		SERVER_COMMAND.test(text) ||
		SERVER_PACKAGES.some((name) => Object.hasOwn(dependencies, name)) ||
		called.some(
			(script) => !seen.includes(script) && servesPages(script, scripts, dependencies, [...seen, name, script]),
		)
	);
}

/** Reads a `package.json`. One that is not valid JSON, as a test fixture can be, describes no application. */
function parseManifest(text) {
	try {
		return JSON.parse(text ?? '{}') ?? {};
	} catch (error) {
		if (error instanceof SyntaxError) {
			return {};
		}

		throw error;
	}
}

/** Describes the Node.js project in `dir`, or returns null when it has nothing to serve or build. */
async function nodeApp(dir, present, readFile) {
	const manifest = parseManifest(await readFile(posix.join(dir, 'package.json')));
	const scripts = manifest.scripts ?? {};
	const named = SERVE_SCRIPTS.filter((name) => scripts[name]);
	const serve = named.find(
		(name) => servesPages(name, scripts, manifest.dependencies ?? {}) && !actsOutside(name, scripts),
	);

	if (named.length === 0 && !scripts.build) {
		return null;
	}

	const folders = foldersAbove(dir);
	const installDir = folders.find((folder) =>
		PACKAGE_MANAGERS.some(({ lockfile }) => present.has(posix.join(folder, lockfile))),
	);
	const manager = PACKAGE_MANAGERS.find(({ lockfile }) => present.has(posix.join(installDir ?? dir, lockfile)));
	const modernYarn = manager?.name === 'yarn' && present.has(posix.join(installDir, MODERN_YARN.settings));
	const hasPackages = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).length > 0;
	const runner = `${manager?.name ?? 'npm'} run`;
	const build = scripts.build && serve !== 'dev' ? `${runner} build` : null;
	const isRefused = build !== null && actsOutside('build', scripts);
	let install = manager?.install ?? null;

	if (modernYarn) {
		install = MODERN_YARN.install;
	} else if (!manager && hasPackages) {
		install = 'npm install --ignore-scripts --no-audit --no-fund --no-package-lock';
	}

	return {
		kind: 'node',
		dir,
		installDir: installDir ?? dir,
		install,
		build: isRefused ? null : build,
		start: serve ? `${runner} ${serve}` : null,
		refused: isRefused ? build : null,
		unproven: !serve && named.length > 0 ? `${runner} ${named[0]}` : null,
		outputDir: null,
		path: '/',
		env: {},
	};
}

/** Describes the folder of a changed HTML page, or of the nearest `index.html`, as plain files to serve. */
function staticApp(changed, present) {
	const page =
		changed.find((path) => /\.html?$/.test(path) && present.has(path)) ??
		changed
			.flatMap((path) => foldersAbove(posix.dirname(path)))
			.map((folder) => posix.join(folder, 'index.html'))
			.find((path) => present.has(path));

	if (!page) {
		return null;
	}

	const folder = posix.dirname(page);
	const file = posix.basename(page);

	return {
		kind: 'static',
		dir: folder === '.' ? '' : folder,
		installDir: '',
		install: null,
		build: null,
		start: null,
		outputDir: null,
		path: file === 'index.html' ? '/' : `/${file}`,
		env: {},
	};
}
