// Finds what a project looks like, from its own files: its colours, corner radius, font, icon and name. Doubt means no look.
import { posix } from 'node:path';
import { BRAND_COLOUR, colourfulness, hexOf, isDark, parseColour } from '../core/colour/colour.mjs';
import { kindOf } from '../pull-request/applicability.mjs';
import { PROJECT_FILE, folderOf, foldersAbove, parseManifest } from './detect-app.mjs';
import { readGroups, readTokens } from './read-tokens.mjs';

/**
 * The colours of one theme, each as `#rrggbb`, or `null` where the project names none.
 *
 * @typedef {{ page: string, card: string | null, fg: string, muted: string | null, accent: string, line: string | null }} Colours
 */

/**
 * What a project looks like.
 *
 * @typedef {object} Look
 * @property {string} dir Folder of the project.
 * @property {string | null} source Where the colours are from, or `null` without any.
 * @property {Colours | null} light Colours of the light theme, if it has one.
 * @property {Colours | null} dark Colours of the dark theme, if it has one.
 * @property {Record<'light' | 'dark', import('../../render/colours/group-colours.mjs').GroupTokens | null> | null} [groups] The colours with
 *     which it tells things apart, if it has any.
 * @property {string | null} radius Radius of its corners, as CSS.
 * @property {string | null} font Names of its fonts, as CSS.
 * @property {string | null} icon Its icon as a `data:` address.
 * @property {string | null} name Its name.
 */

/** The most style sheets and files of a theme read, and the most icons tried. */
const MAX_SHEETS = 8;
const MAX_THEMES = 4;
const MAX_ICONS = 3;

/** The largest icon that a page carries, in bytes. */
export const MAX_ICON_BYTES = 40_000;

/** The least size of an icon that a manifest lists, in pixels, so that it is sharp on every screen. */
const LEAST_ICON = 48;

/** The longest name shown. */
const MAX_NAME = 40;

/** Kinds of file that say nothing about what a project looks like. */
const NOT_SHOWN = ['test', 'generated', 'tooling'];

/** Folders inside a project that show something other than the project itself. */
const NOT_ITSELF = /(?:^|\/)(?:examples?|samples?|demos?|playgrounds?|templates?|docs?|stories|storybook|themes)\//i;

/** Style sheets by how much their name promises, the best first. */
const SHEETS = [
	/(?:^|[/_.-])(?:theme|tokens?|variables|vars|colou?rs|globals?|design|palette)[^/]*\.(?:css|scss|pcss|less)$/i,
	/(?:^|[/_.-])(?:index|main|app|styles?|base|root|layout)\.(?:css|scss|pcss|less)$/i,
	/(?<!\.module)\.(?:css|scss|pcss|less)$/i,
];

/** Files that hold a theme as code, the best first. */
const THEMES = [
	/(?:^|\/)tailwind\.config\.[cm]?[jt]s$/i,
	/(?:^|[/_.-])(?:theme|palette|colou?rs)[^/]*\.(?:[cm]?[jt]sx?|json)$/i,
	/(?:^|\/)themes?\/(?:index|colou?rs|palette)\.(?:[cm]?[jt]sx?|json)$/i,
];

const WEB_MANIFEST = /(?:^|\/)(?:manifest\.(?:json|webmanifest)|site\.webmanifest)$/;

/** Usual names of an icon, the best first. */
const ICON_NAMES = [
	/(?:^|\/)favicon\.svg$/i,
	/(?:^|\/)favicon[^/]*\.png$/i,
	/(?:^|\/)favicon\.ico$/i,
	/(?:^|\/)icon[^/]*\.(?:svg|png)$/i,
	/(?:^|\/)logo\.(?:svg|png)$/i,
];

/** How each kind of image begins. */
const IMAGES = [
	['image/png', (bytes) => bytes.subarray(1, 4).toString('latin1') === 'PNG'],
	['image/x-icon', (bytes) => bytes.length > 4 && bytes.readUInt32LE(0) === 0x1_0000],
	['image/jpeg', (bytes) => bytes.subarray(0, 3).toString('hex') === 'ffd8ff'],
	['image/webp', (bytes) => bytes.subarray(8, 12).toString('latin1') === 'WEBP'],
	[
		'image/svg+xml',
		(bytes) =>
			/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(bytes.toString('utf8')),
	],
];

/**
 * Returns an image as a `data:` address, going by what it holds and not by its name.
 *
 * @param {Buffer | null} bytes The file.
 * @returns {string | null} The address, or `null` for anything else and for an image that is too large.
 */
export function iconAddress(bytes) {
	if (!bytes || bytes.length > MAX_ICON_BYTES) {
		return null;
	}

	const type = IMAGES.find(([, matches]) => matches(bytes))?.[0];

	return type ? `data:${type};base64,${bytes.toString('base64')}` : null;
}

/** Returns a name to show, or `null` for one that is empty, too long, or a placeholder that is filled in later. */
export function nameToShow(name) {
	const text = typeof name === 'string' ? name.trim() : '';

	return text && text.length <= MAX_NAME && !/[%{}]/.test(text) ? text : null;
}

/** Returns the folders that are projects of their own. */
function rootsOf(paths) {
	const marks = paths.filter((path) => {
		const name = posix.basename(path);

		// A Makefile is also in folders that are only a part of a project.
		return (
			(name === 'package.json' || (PROJECT_FILE.test(name) && name !== 'Makefile')) &&
			!NOT_SHOWN.includes(kindOf(path))
		);
	});

	return new Set(marks.map(folderOf));
}

/** Returns the folder of the project that a file is in, which is the root when no other is nearer. */
const projectOf = (path, roots) => foldersAbove(folderOf(path)).find((folder) => roots.has(folder)) ?? '';

/** Orders files by how deep they are. */
const byDepth = (a, b) => a.split('/').length - b.split('/').length;

/** Orders files by the first pattern that they match, and leaves out those that match none. */
const inOrder = (paths, patterns) => {
	const rank = (path) => patterns.findIndex((pattern) => pattern.test(path));

	return paths
		.filter((path) => rank(path) !== -1)
		.sort((a, b) => rank(a) - rank(b) || byDepth(a, b) || a.localeCompare(b));
};

/** Returns the addresses of the icons that a web manifest lists, the smallest that is sharp first. */
function listedIcons({ icons }) {
	const sizeOf = ({ sizes }) => (sizes === 'any' ? LEAST_ICON : Number.parseInt(sizes ?? '0', 10));

	return (Array.isArray(icons) ? icons : [])
		.filter(
			(icon) =>
				typeof icon?.src === 'string' &&
				sizeOf(icon) >= LEAST_ICON &&
				!/maskable|monochrome/.test(icon.purpose ?? ''),
		)
		.sort((a, b) => sizeOf(a) - sizeOf(b))
		.map(({ src }) => src);
}

/** Finds the file that an address in a manifest means. One from the root of the site can be in any folder that is served. */
function fileAt(address, from, paths) {
	const path = posix.normalize(posix.join(folderOf(from), address));

	return paths.includes(path)
		? path
		: paths.filter((other) => `/${other}`.endsWith(posix.normalize(`/${address}`))).sort(byDepth)[0];
}

/** Returns the look that a web manifest gives, which needs a background and a colour that is not grey. */
function coloursOfManifest({ background_color: background, theme_color: theme }) {
	const [page, accent] = [parseColour(background), parseColour(theme)];

	if (!page || !accent || colourfulness(accent) < BRAND_COLOUR) {
		return null;
	}

	const colours = {
		page: hexOf(page),
		card: null,
		fg: isDark(page) ? '#f5f5f5' : '#1a1a1a',
		muted: null,
		accent: hexOf(accent),
		line: null,
	};

	return { light: null, dark: null, [isDark(page) ? 'dark' : 'light']: colours, radius: null, font: null };
}

/**
 * Finds what one project looks like. Tests, examples, generated files, folders of tools and other projects inside it say
 * nothing about that.
 *
 * @param {string} dir Folder of the project.
 * @param {object} repository
 * @param {string[]} repository.paths Every file of the commit.
 * @param {(path: string) => Promise<string | null>} repository.readText Reads a text file.
 * @param {(path: string) => Promise<Buffer | null>} repository.readBytes Reads any file.
 * @returns {Promise<Look | null>} Its look, without colours of a page where it has none, or `null` when nothing is known.
 */
export async function findLook(dir, { paths, readText, readBytes }) {
	const roots = rootsOf(paths).add(dir);
	const inside = paths.filter((path) => {
		const own = dir ? path.slice(dir.length + 1) : path;

		return projectOf(path, roots) === dir && !NOT_SHOWN.includes(kindOf(path)) && !NOT_ITSELF.test(own);
	});
	const manifestPath = inside.filter((path) => WEB_MANIFEST.test(path)).sort(byDepth)[0];
	const packagePath = posix.join(dir, 'package.json');
	const read = async (path) => parseManifest(path && inside.includes(path) ? await readText(path) : null);
	const sheets = inOrder(inside, SHEETS).slice(0, MAX_SHEETS);
	const themes = inOrder(inside, THEMES).slice(0, MAX_THEMES);
	const readAll = async (files) => (await Promise.all(files.map(readText))).filter((text) => text !== null);
	const [manifest, packaged, texts, inCode] = await Promise.all([
		read(manifestPath),
		read(packagePath),
		readAll(sheets),
		readAll(themes),
	]);
	const tokens = readTokens(texts);
	const groups = readGroups(texts, inCode);
	const colours = tokens ?? coloursOfManifest(manifest);
	const icons = [
		...listedIcons(manifest).map((address) => fileAt(address, manifestPath, inside)),
		typeof packaged.icon === 'string' ? fileAt(packaged.icon, packagePath, inside) : null,
		...inOrder(inside, ICON_NAMES),
	].filter(Boolean);
	let icon = null;

	for (const path of [...new Set(icons)].slice(0, MAX_ICONS)) {
		icon ??= iconAddress(await readBytes(path));
	}

	const name = nameToShow(packaged.displayName) ?? nameToShow(manifest.short_name) ?? nameToShow(manifest.name);

	if (!colours && !icon && !groups) {
		return null;
	}

	return {
		dir,
		source: colours ? (tokens ? 'its style sheets' : manifestPath) : null,
		light: null,
		dark: null,
		radius: null,
		font: null,
		...colours,
		groups,
		icon,
		name,
	};
}

/**
 * Finds the look of the application on screen, and that of the one project that a pull request changes. A change to
 * several projects has none, because no project stands for the others.
 *
 * @param {object} input
 * @param {string[]} input.paths Every file of the head commit.
 * @param {string[]} input.changed The changed files.
 * @param {string | null} input.appDir Folder of the application, or `null` without one.
 * @param {(path: string) => Promise<string | null>} input.readText Reads a text file of the head commit.
 * @param {(path: string) => Promise<Buffer | null>} input.readBytes Reads any file of the head commit.
 * @returns {Promise<{ app: Look | null, change: Look | null, changeDir: string | null }>} Both looks, and the folder of the
 *     one project that changes, or `null` when several do.
 */
export async function findLooks({ paths, changed, appDir, ...readers }) {
	const roots = rootsOf(paths);
	const code = changed.filter((path) => ![...NOT_SHOWN, 'docs', 'lockfile'].includes(kindOf(path)));
	const parts = code.filter((path) => kindOf(path) !== 'manifest');
	// A manifest can change along with a package below it, so one counts only where nothing else changes.
	const telling = parts.length > 0 ? parts : code;
	const projects = [...new Set(telling.map((path) => projectOf(path, roots)))];
	const looks = new Map();

	for (const dir of new Set([...(appDir === null ? [] : [appDir]), ...(projects.length === 1 ? projects : [])])) {
		looks.set(dir, await findLook(dir, { paths, ...readers }));
	}

	return {
		app: appDir === null ? null : (looks.get(appDir) ?? null),
		change: projects.length === 1 ? (looks.get(projects[0]) ?? null) : null,
		changeDir: projects.length === 1 ? projects[0] : null,
	};
}
