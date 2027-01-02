// Measures the size of what each commit ships, and names the system and the tools that measurements ran on.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { platform } from 'node:os';
import { extname, join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { openPage } from '../browser/browser.mjs';
import { openingOf, visit } from '../browser/capture.mjs';
import { CliError } from '../core/cli-error.mjs';
import { run } from '../core/processes/processes.mjs';

/** Where build tools put the files a visitor downloads, the most specific first. */
export const OUTPUT_DIRS = [
	'.next/static',
	'.output/public',
	'.svelte-kit/output/client',
	'public/build',
	'dist',
	'build',
	'out',
	'_site',
];

const GROUPS = {
	JavaScript: ['.js', '.mjs', '.cjs'],
	CSS: ['.css'],
	HTML: ['.html', '.htm'],
	Images: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.ico'],
	Fonts: ['.woff', '.woff2', '.ttf', '.otf'],
	WebAssembly: ['.wasm'],
};

/**
 * What only the development server of a tool puts into a page or a script. It serves files that are neither joined nor
 * shortened, so their sizes and times are not those of the built project.
 */
const DEVELOPMENT =
	/\/@vite\/client|webpack-dev-server\/client|webpack\/hot\/|_next\/static\/development\/|_next\/webpack-hmr|__parcel__HMR|__turbopack_hmr|ng-cli-ws|\/__webpack_hmr/i;

/** Programs whose version affects a measurement, with the arguments that print it. */
const TOOLS = {
	go: ['Go', 'version'],
	dotnet: ['.NET', '--version'],
	python3: ['Python', '--version'],
	python: ['Python', '--version'],
	cargo: ['Cargo', '--version'],
	java: ['Java', '-version'],
	ruby: ['Ruby', '--version'],
	php: ['PHP', '--version'],
	deno: ['Deno', '--version'],
	bun: ['Bun', '--version'],
};

/** Size of a file, as stored and as a server sends it compressed. */
const sizeOf = (bytes) => ({ raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length });

/** Returns the display group of a file. */
function groupOf(path) {
	const extension = extname(path).toLowerCase();

	return Object.keys(GROUPS).find((name) => GROUPS[name].includes(extension)) ?? 'Other';
}

/**
 * Removes the content hash from a built file's path, so that the same file matches in both commits.
 * Files whose whole name is a hash become `*`, and are compared together.
 *
 * @param {string} path Path with forward slashes.
 * @returns {string} The path with each hash replaced by `*`.
 */
export function stableName(path) {
	const hash = /^(?=[^/]*\d)[A-Za-z0-9_-]{16,}$|^(?=.*\d)[a-f0-9]{8,}$/;
	// Vite and Rollup write eight characters of this kind. The first part of a name is never one, and words such as
	// `MyWidget` are none.
	const shortHash = /^(?=.*[A-Z])(?=.*[a-z])(?!(?:[A-Z]?[a-z]+[-_]?)+$)[A-Za-z0-9_-]{8}$/;

	return path
		.split('/')
		.map((segment) => {
			const parts = segment.split('.');

			return parts
				.map((part, index) => {
					const isName = parts.length === 1 || index < parts.length - 1;

					if (!isName) {
						return part;
					}

					return hash.test(part) || (index > 0 && shortHash.test(part))
						? '*'
						: part.replace(/([-_])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9]{8,}$/, '$1*');
				})
				.join('.');
		})
		.join('/');
}

/**
 * Adds up the files a commit ships, by group and by file.
 *
 * @param {string} folder Folder of built files, or of a plain site.
 * @returns {{ groups: Record<string, { raw: number, gzip: number }>, files: Record<string, { raw: number, gzip: number, count: number }> }}
 *     Totals per group, and per stable file name.
 */
export function measureFolder(folder) {
	const groups = {};
	const files = {};

	for (const path of listFiles(folder)) {
		if (path.endsWith('.map')) {
			continue;
		}

		const size = sizeOf(readFileSync(join(folder, path)));
		const name = stableName(path);

		groups[groupOf(path)] = add(groups[groupOf(path)], size);
		files[name] = { ...add(files[name], size), count: (files[name]?.count ?? 0) + 1 };
	}

	return { groups, files };
}

/** Adds two sizes, the first of which may not exist yet. */
function add(total = { raw: 0, gzip: 0 }, size) {
	return { raw: total.raw + size.raw, gzip: total.gzip + size.gzip };
}

/** Lists the files beneath a folder with forward slashes, skipping packages and hidden entries. */
function listFiles(folder, root = folder) {
	return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const path = join(folder, entry.name);

		if (entry.name.startsWith('.') || entry.name === 'node_modules') {
			return [];
		}

		if (entry.isDirectory()) {
			return listFiles(path, root);
		}

		return entry.isFile() ? [relative(root, path).split(sep).join('/')] : [];
	});
}

/**
 * Finds the folder of built files. A project without a page has one only when it is built, because its own
 * folders may share a usual name.
 *
 * @param {string} appDir Folder of the application.
 * @param {import('../project/detect-app.mjs').App} app How the application is run.
 * @returns {string | null} Its path inside `appDir`, `''` for a plain site, or `null` when there is none.
 */
export function findOutput(appDir, app) {
	if (app.kind === 'static') {
		return '';
	}

	if (app.kind === 'none' && !app.build) {
		return null;
	}

	return [app.outputDir, ...OUTPUT_DIRS].filter(Boolean).find((folder) => existsSync(join(appDir, folder))) ?? null;
}

/** Reads what one request downloaded, or why it could not be read. Returns null for an answer without a file. */
async function readDownload(request) {
	const about = { type: request.resourceType(), pathname: new URL(request.url()).pathname };

	try {
		const response = await request.response();

		return response?.ok() ? { ...about, body: await response.body() } : null;
	} catch (error) {
		return { ...about, error };
	}
}

/**
 * Opens a page and adds up everything it downloads from this computer.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} origin Address of the site.
 * @param {string} path Page to open.
 * @param {'desktop' | 'mobile'} [size] Size of the page.
 * @returns {Promise<{ groups: Record<string, { raw: number, gzip: number }>, requests: number, isDevelopment: boolean }>}
 *     Totals per group, the number of files, and whether a development server sent them.
 * @throws {CliError} When the page answers with an error, or when the size of a file cannot be read.
 */
export async function measurePageLoad(browser, origin, path, size = 'desktop') {
	const { page, close } = await openPage(browser, openingOf(size));
	const downloads = [];

	// A stream that stays open never finishes, and the browser drops a body once the page goes on to another one.
	page.on('requestfinished', (request) => {
		if (request.url().startsWith('http')) {
			downloads.push(readDownload(request));
		}
	});

	try {
		const status = await visit(page, `${origin}${path}`);

		if (status >= 400) {
			throw new CliError(`\`${path}\` answered with status ${status}`);
		}

		const loaded = (await Promise.all(downloads)).filter((download) => download !== null);
		const groups = {};

		for (const { type, pathname, body, error } of loaded) {
			if (error) {
				throw new CliError(`the size of \`${pathname}\` could not be read: ${error.message.split('\n')[0]}`);
			}

			const group = type === 'document' ? 'HTML' : groupOf(pathname);

			groups[group] = add(groups[group], sizeOf(body));
		}

		const isDevelopment = loaded.some(({ pathname, body }) =>
			DEVELOPMENT.test(`${pathname}\n${body.toString('latin1')}`),
		);

		return { groups, requests: loaded.length, isDevelopment };
	} finally {
		await close();
	}
}

/**
 * Says on what kind of system the measurements were taken. Its processor and its number of cores stay out, because they
 * tell a reader about the computer of the person who ran this.
 *
 * @param {boolean} usesNode Whether the project runs on Node.js, whose version then matters.
 * @returns {string} The operating system, and any Node.js version.
 */
export function describeSystem(usesNode) {
	const system = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[platform()] ?? platform();

	return `${system}${usesNode ? `, Node.js ${process.versions.node}` : ''}`;
}

/**
 * Names the version of each known tool that some commands use.
 *
 * @param {(string | null | undefined)[]} commands Command lines.
 * @param {{ cwd: string, env: NodeJS.ProcessEnv, limits?: string[] }} options Where and how they run, since a project can
 *     pick a version, and the words of the program that limits what they reach.
 * @returns {Promise<string[]>} For example `Go 1.26.1`. A tool that reports no version is left out.
 */
export async function describeTools(commands, options) {
	const words = new Set(commands.flatMap((command) => command?.split(/[\s;&|()]+/) ?? []));
	const used = Object.entries(TOOLS).filter(([program]) => words.has(program));
	const versions = await Promise.all(
		used.map(async ([program, [name, argument]]) => {
			const { stdout, stderr } = await run(program, [argument], options);
			const version = /\d+\.\d+(?:\.\d+)?/.exec(stdout || stderr)?.[0];

			return version ? `${name} ${version}` : [];
		}),
	);

	return versions.flat();
}
