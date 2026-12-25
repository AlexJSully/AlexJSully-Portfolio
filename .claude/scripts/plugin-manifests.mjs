// Checks what makes a skill directory installable as an agent plugin: each skill's own plugin
// manifest, the files a plugin may hold, and the marketplace at the repository root that lists them.
//
// These rules follow what VS Code, Claude Code, the Copilot CLI, and `npx skills` read and what the
// Claude directory accepts, not the Agent Skills specification, so they change when one of those does.
// `check-skill-publishability.mjs` runs them and reports the result.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { crc32, inflateSync } from 'node:zlib';
import { isInside } from './file-system.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');
const SKILL_DIR = join(REPO_ROOT, '.claude', 'skills');

/**
 * The manifest that makes a skill directory load in place as the plugin `<name>@skills-dir`, so the
 * files in `agents/` register as agents a run can delegate to instead of sitting there as unread
 * text. A marketplace install needs no manifest to find `agents/`, but every skill the marketplace
 * lists carries one, because its `description` is what the entry is checked against.
 */
export const PLUGIN_MANIFEST = join('.claude-plugin', 'plugin.json');

/**
 * Manifests a host reads ahead of `.claude-plugin/plugin.json`. VS Code prefers `.plugin/plugin.json`
 * and a root `plugin.json` declaring the Agent Plugins `$schema`, a format that finds skills only
 * under `skills/`, so the directory's own `SKILL.md` would load as nothing. The Copilot CLI prefers
 * all three. Each is a second copy of the name and description for hosts to disagree over.
 */
const COMPETING_PLUGIN_MANIFESTS = [
	'plugin.json',
	join('.plugin', 'plugin.json'),
	join('.github', 'plugin', 'plugin.json'),
];

/**
 * The file VS Code renders as a plugin's page, read from the plugin root under exactly this name.
 * It has no fallback to `SKILL.md` or to the description, so a plugin without one shows an empty page.
 */
const PLUGIN_README = 'README.md';

/**
 * The image the Claude directory takes a plugin's listing icon from, found at this path without an `icon`
 * key in the manifest. Only a skill in {@link SKILLS_WITH_SCRIPTS} carries one.
 */
const PLUGIN_ICON = join('.claude-plugin', 'icon.png');

/** The manifest keys that link a Claude directory listing to a page, each of which must be an `https://` URL. */
const LISTING_URLS = ['homepage', 'repository', 'documentationUrl', 'supportUrl', 'privacyPolicyUrl'];

/** The shortest and longest side, in pixels, the Claude directory accepts for an icon. */
const ICON_SIDE = { min: 512, max: 2048 };

/** The size in bytes an icon must stay under, which the Claude directory gives as 2 MB. */
const ICON_BYTES_LIMIT = 2_000_000;

/** The signature every PNG opens with, before its first chunk. */
const PNG_SIGNATURE = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');

/**
 * The catalogue that offers each skill as a plugin. It sits at the repository root because VS Code
 * looks for a marketplace nowhere else, and this is the one path under it that VS Code, Claude
 * Code, the Copilot CLI, and `npx skills` all read.
 */
export const MARKETPLACE_MANIFEST = join('.claude-plugin', 'marketplace.json');

/**
 * Marketplace paths that VS Code and the Copilot CLI try before `MARKETPLACE_MANIFEST`. The first
 * one found is the whole catalogue, so any of these would hide it.
 */
export const SHADOWING_MARKETPLACES = [
	'marketplace.json',
	join('.plugin', 'marketplace.json'),
	join('.github', 'plugin', 'marketplace.json'),
];

/**
 * The only keys a marketplace entry may carry. VS Code keeps `name`, `description`, `version`, and
 * `source` from an entry and drops the rest, so anything else, a component above all, would exist
 * in Claude Code alone. `version` is left out too, because it pins installs exactly as it does in
 * `plugin.json`.
 */
const ENTRY_KEYS = ['name', 'source', 'description'];

/**
 * Listed skills that run bundled `scripts/`, which the Claude directory accepts only from a Verified
 * publisher. {@link directoryProblem} does not apply to them, and each carries a {@link PLUGIN_ICON}. A
 * script or an image added to any other listed skill fails the check.
 */
const SKILLS_WITH_SCRIPTS = ['create-pr-artifacts'];

/**
 * The file types the Claude directory accepts in a new plugin whose publisher is not Verified. No image
 * type is here because the directory's policy check refuses such a plugin for holding one, its icon included.
 */
const DIRECTORY_FILE_TYPES = ['.md', '.txt', '.json', '.yaml', '.yml'];

/**
 * Files of an accepted type that the Claude directory still restricts: agent instructions and package
 * manager configuration.
 */
const DIRECTORY_RESTRICTED_NAMES = [
	'CLAUDE.md',
	'AGENTS.md',
	'package.json',
	'package-lock.json',
	'npm-shrinkwrap.json',
	'pnpm-lock.yaml',
	'pnpm-workspace.yaml',
	'.yarnrc.yml',
	'requirements.txt',
];

/** Returns whether `value` is a string that is not empty. */
function isText(value) {
	return typeof value === 'string' && value !== '';
}

/**
 * Checks every skill's plugin manifest, then the files, icon, and listing details of each offered
 * skill, then the marketplace that lists them.
 *
 * @param {string[]} skills Directory names under `.claude/skills/`.
 * @param {string[]} offered The skills an installer may offer, which the marketplace must list exactly.
 * @returns {{ file: string, message: string }[]} One entry per failure, empty when every rule holds.
 */
export function checkPlugins(skills, offered) {
	const failures = [];
	const fail = (file, message) => failures.push({ file, message });
	const manifests = new Map(skills.map((name) => [name, checkPluginManifest(name, fail)]));

	for (const name of offered) {
		checkPluginFiles(name, fail);

		const icon = SKILLS_WITH_SCRIPTS.includes(name) ? iconProblem(name) : null;

		if (icon) {
			fail(`.claude/skills/${name}/${PLUGIN_ICON}`, icon);
		}

		const manifest = manifests.get(name);

		if (manifest) {
			checkListing(name, manifest, fail);
		}
	}

	checkMarketplace(offered, manifests, fail);

	return failures;
}

/**
 * Reads a JSON file that must hold an object, reporting against `label` when it does not parse or
 * holds some other value.
 *
 * @param {string} path Absolute path of the file.
 * @param {string} label Repository-relative path the failure is reported against.
 * @param {(file: string, message: string) => void} fail Records one failure.
 * @returns {Record<string, unknown> | null} The parsed object, or `null` once the reason is reported.
 */
export function readJsonObject(path, label, fail) {
	let value;

	try {
		value = JSON.parse(readFileSync(path, 'utf8'));
	} catch (error) {
		fail(label, `does not parse as JSON: ${error.message}`);

		return null;
	}

	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		fail(label, 'is not a JSON object');

		return null;
	}

	return value;
}

/**
 * Checks a skill's plugin manifest, where it has one, and that no competing manifest sits beside
 * it. Whether a skill needs one at all is the marketplace's question.
 *
 * @param {string} name Directory name of the skill under `.claude/skills/`.
 * @param {(file: string, message: string) => void} fail Records one failure.
 * @returns {Record<string, unknown> | null | undefined} The parsed manifest, `null` when it could
 *     not be read, or `undefined` when the skill has none.
 */
function checkPluginManifest(name, fail) {
	const manifestPath = join(SKILL_DIR, name, PLUGIN_MANIFEST);
	const label = `.claude/skills/${name}/${PLUGIN_MANIFEST}`;

	for (const competing of COMPETING_PLUGIN_MANIFESTS) {
		if (existsSync(join(SKILL_DIR, name, competing))) {
			fail(
				`.claude/skills/${name}/${competing}`,
				`a host reads this ahead of ${PLUGIN_MANIFEST}; keep one manifest`,
			);
		}
	}

	if (!existsSync(manifestPath)) {
		return undefined;
	}

	const manifest = readJsonObject(manifestPath, label, fail);

	if (!manifest) {
		return null;
	}

	if (manifest.name !== name) {
		fail(label, `name "${manifest.name}" does not match the directory name "${name}"`);
	}

	// Without a version, Claude Code keys a marketplace install on the commit it came from, so a
	// push to the default branch reaches recipients the way it already does through `npx skills`.
	if (Object.hasOwn(manifest, 'version')) {
		fail(label, 'sets a version, which pins Claude Code marketplace installs until someone bumps it');
	}

	if (!isText(manifest.author?.name)) {
		fail(label, 'has no `author.name`, so the Claude directory warns that the plugin has no author');
	}

	if (Object.hasOwn(manifest, 'agents')) {
		checkAgentPaths(name, manifest.agents, label, fail);
	}

	return manifest;
}

/**
 * Checks that an offered skill's manifest fills in its Claude directory listing, which shows a missing
 * value as "Not set" and which `claude plugin validate` does not report.
 *
 * @param {string} name Directory name of the skill under `.claude/skills/`.
 * @param {Record<string, unknown>} manifest The skill's parsed manifest.
 * @param {(file: string, message: string) => void} fail Records one failure.
 */
function checkListing(name, manifest, fail) {
	const label = `.claude/skills/${name}/${PLUGIN_MANIFEST}`;
	const isHttps = (key) => isText(manifest[key]) && URL.parse(manifest[key])?.protocol === 'https:';
	const readme = `/.claude/skills/${name}/${PLUGIN_README}`;

	if (!isText(manifest.displayName)) {
		fail(label, 'needs a `displayName`, the name the Claude directory lists it by');
	}

	if (!Array.isArray(manifest.keywords) || manifest.keywords.length === 0 || !manifest.keywords.every(isText)) {
		fail(label, 'needs `keywords`, a list of one or more search terms');
	}

	for (const key of LISTING_URLS.filter((key) => !isHttps(key))) {
		fail(label, `needs an https:// \`${key}\` for its Claude directory listing`);
	}

	if (isHttps('documentationUrl') && !manifest.documentationUrl.endsWith(readme)) {
		fail(label, `\`documentationUrl\` must end in ${readme}, the page that documents this plugin`);
	}
}

/**
 * Checks the paths a manifest's `agents` key points at, in place of the default `agents/` folder.
 *
 * An install copies the skill directory and nothing beside it, so a path reaching outside that
 * directory resolves here and breaks in every recipient's copy. Claude Code also requires each
 * path to start with `./`.
 *
 * @param {string} name Directory name of the skill under `.claude/skills/`.
 * @param {unknown} agents The manifest's `agents` value, which should be a path or a list of paths.
 * @param {string} label Repository-relative path of the manifest, for reporting.
 * @param {(file: string, message: string) => void} fail Records one failure.
 */
function checkAgentPaths(name, agents, label, fail) {
	const skillRoot = join(SKILL_DIR, name);

	for (const target of [agents].flat()) {
		if (typeof target !== 'string' || !target.startsWith('./')) {
			fail(label, `declares agent ${JSON.stringify(target)}; each entry must be a path starting with "./"`);

			continue;
		}

		const resolved = resolve(skillRoot, target);

		if (!existsSync(resolved)) {
			fail(label, `declares agent "${target}", which does not exist in the skill directory`);
		} else if (!isInside(realpathSync(resolved), realpathSync(skillRoot))) {
			fail(label, `declares agent "${target}", which is outside the skill directory, so no install copies it`);
		}
	}
}

/**
 * Checks that a skill holds only files its installers and, unless it is in {@link SKILLS_WITH_SCRIPTS},
 * the Claude directory accept, reporting each file at most once. A symbolic link is reported rather than
 * followed, because `gh skill` installs the text of the path it points to in the file's place.
 *
 * @param {string} name Directory name of the skill under `.claude/skills/`.
 * @param {(file: string, message: string) => void} fail Records one failure.
 * @param {string} [file] File or folder to check, relative to the skill directory. Defaults to all of it.
 */
function checkPluginFiles(name, fail, file = '') {
	const path = join(SKILL_DIR, name, file);
	const stats = lstatSync(path);

	if (stats.isDirectory()) {
		readdirSync(path).forEach((entry) => checkPluginFiles(name, fail, join(file, entry)));

		return;
	}

	// `.gitignore` keeps `.DS_Store` out of every commit, so no submission or install carries one.
	if (basename(file) === '.DS_Store') {
		return;
	}

	const problem = stats.isSymbolicLink()
		? 'is a symbolic link, which `gh skill` installs as the text of its path; commit a regular file'
		: (nestingProblem(file) ?? (SKILLS_WITH_SCRIPTS.includes(name) ? null : directoryProblem(file)));

	if (problem) {
		fail(`.claude/skills/${name}/${file}`, problem);
	}
}

/**
 * Returns why a file's location makes a second plugin out of part of this one.
 *
 * @param {string} file Path of the file relative to the plugin root.
 * @returns {string | null} The reason, or `null` when the file may stay.
 */
function nestingProblem(file) {
	const folders = dirname(file).split(sep);

	// The plugin's own `.claude-plugin/` is the one at index 0.
	return folders.includes('.claude') || folders.lastIndexOf('.claude-plugin') > 0
		? 'sits in a plugin folder nested inside this one, and each marketplace entry offers one plugin'
		: null;
}

/**
 * Returns why a file does not belong in a plugin submitted to the Claude directory.
 *
 * @param {string} file Path of the file relative to the plugin root.
 * @returns {string | null} The reason, or `null` when the file may stay.
 */
function directoryProblem(file) {
	if (DIRECTORY_RESTRICTED_NAMES.includes(basename(file))) {
		return `the Claude directory restricts a file named ${basename(file)}`;
	}

	if (!DIRECTORY_FILE_TYPES.includes(extname(file).toLowerCase())) {
		return `is not a file type the Claude directory accepts (${DIRECTORY_FILE_TYPES.join(', ')})`;
	}

	return null;
}

/**
 * Checks that the marketplace offers exactly the skills an installer may offer, each as a plugin
 * rooted at its own skill directory.
 *
 * @param {string[]} offered The skills an installer may offer.
 * @param {Map<string, Record<string, unknown> | null | undefined>} manifests Each skill's manifest,
 *     as `checkPluginManifest` returned it.
 * @param {(file: string, message: string) => void} fail Records one failure.
 */
function checkMarketplace(offered, manifests, fail) {
	const label = MARKETPLACE_MANIFEST;

	for (const path of SHADOWING_MARKETPLACES) {
		if (existsSync(join(REPO_ROOT, path))) {
			fail(path, `VS Code and the Copilot CLI read this ahead of ${label}, so it hides that catalogue`);
		}
	}

	if (!existsSync(join(REPO_ROOT, label))) {
		fail(label, 'missing, so no skill is installable as a plugin');

		return;
	}

	const manifest = readJsonObject(join(REPO_ROOT, label), label, fail);

	if (!manifest) {
		return;
	}

	if (!manifest.name || !manifest.owner?.name) {
		fail(label, 'needs a `name` and an `owner.name`, which every host requires');
	}

	// VS Code resolves a `./` source under `pluginRoot` and Claude Code ignores it for one, so the
	// same entry would name two different directories.
	if (manifest.metadata?.pluginRoot !== undefined) {
		fail(label, 'sets `metadata.pluginRoot`, which VS Code and Claude Code apply differently');
	}

	if (!Array.isArray(manifest.plugins)) {
		fail(label, 'has no `plugins` array');

		return;
	}

	const listed = manifest.plugins.map((entry) => entry?.name);

	for (const name of offered.filter((skill) => !listed.includes(skill))) {
		fail(label, `does not list "${name}", which every other installer offers`);
	}

	for (const name of new Set(listed.filter((name, index) => listed.indexOf(name) !== index))) {
		fail(label, `lists "${name}" more than once`);
	}

	// A repeated entry is reported once above, so only its first occurrence is checked in full.
	for (const entry of manifest.plugins.filter((entry, index) => listed.indexOf(entry?.name) === index)) {
		checkMarketplaceEntry(entry, offered, manifests, fail);
	}
}

/**
 * Returns the entry of a folder under exactly the given name, without following a symbolic link.
 *
 * The name is matched against the listing rather than tested with `existsSync`, because a
 * case-insensitive file system also finds `readme.md`, which GitHub does not serve under the name
 * VS Code requests.
 *
 * @param {string} folder Absolute path of the folder.
 * @param {string} name Name of the entry, in the case it must have.
 * @returns {import('node:fs').Dirent | undefined} The entry, or `undefined` when there is none.
 */
function entryNamed(folder, name) {
	return readdirSync(folder, { withFileTypes: true }).find((entry) => entry.name === name);
}

/**
 * Returns whether a skill directory holds a {@link PLUGIN_README} that is a regular file, under
 * exactly that name.
 *
 * The entry is not followed if it is a symbolic link: GitHub serves a link as the text of the path it
 * points to, which VS Code can show before install and which `gh skill` installs in the file's place.
 *
 * @param {string} name Directory name of the skill under `.claude/skills/`.
 * @returns {boolean} True when the README is a regular file.
 */
function hasRegularReadme(name) {
	return entryNamed(join(SKILL_DIR, name), PLUGIN_README)?.isFile() ?? false;
}

/**
 * Splits a PNG into its chunks, stopping at one that is cut short or does not match its checksum.
 *
 * @param {Buffer} image The file's contents, starting with {@link PNG_SIGNATURE}.
 * @returns {{ type: string, data: Buffer }[]} The chunks before that point, in order.
 */
function pngChunks(image) {
	const chunks = [];
	let offset = PNG_SIGNATURE.length;

	// Around its data, a chunk holds a 4-byte length, a 4-byte type, and a 4-byte checksum.
	while (offset + 12 <= image.length) {
		const end = offset + 12 + image.readUInt32BE(offset);

		if (end > image.length || crc32(image.subarray(offset + 4, end - 4)) !== image.readUInt32BE(end - 4)) {
			break;
		}

		chunks.push({
			type: image.toString('latin1', offset + 4, offset + 8),
			data: image.subarray(offset + 8, end - 4),
		});
		offset = end;
	}

	return chunks;
}

/**
 * Returns why a PNG's image data cannot be read, which is what a file cut short or altered holds.
 *
 * @param {{ type: string, data: Buffer }[]} chunks The chunks {@link pngChunks} returned.
 * @returns {string | null} The reason, or `null` when every chunk is intact and the data decompresses.
 */
function imageDataProblem(chunks) {
	if (chunks.at(-1)?.type !== 'IEND') {
		return 'part of the file is missing or altered';
	}

	try {
		inflateSync(Buffer.concat(chunks.filter(({ type }) => type === 'IDAT').map(({ data }) => data)));
	} catch (error) {
		return error.message;
	}

	return null;
}

/**
 * Returns why the Claude directory would refuse a skill's {@link PLUGIN_ICON}. The directory reads the
 * file only the first time a plugin is saved or submitted, so correcting it later changes no listing.
 *
 * @param {string} name Directory name of the skill under `.claude/skills/`.
 * @returns {string | null} The reason, or `null` when the icon is accepted, or when it or its folder is
 *     a symbolic link, which {@link checkPluginFiles} reports.
 */
function iconProblem(name) {
	const path = join(SKILL_DIR, name, PLUGIN_ICON);
	const folder = entryNamed(join(SKILL_DIR, name), dirname(PLUGIN_ICON));
	const icon = folder?.isDirectory() ? entryNamed(dirname(path), basename(PLUGIN_ICON)) : undefined;

	if (folder?.isSymbolicLink() || icon?.isSymbolicLink()) {
		return null;
	}

	if (!icon?.isFile()) {
		return 'is missing, so the Claude directory lists the plugin without an icon';
	}

	const image = readFileSync(path);

	if (!image.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
		return 'is not a PNG';
	}

	if (image.length >= ICON_BYTES_LIMIT) {
		return `is ${image.length} bytes; the Claude directory needs fewer than ${ICON_BYTES_LIMIT}`;
	}

	const chunks = pngChunks(image);
	const header = chunks[0];

	if (header?.type !== 'IHDR' || header.data.length !== 13) {
		return 'is damaged: it has no intact PNG header';
	}

	const width = header.data.readUInt32BE(0);
	const height = header.data.readUInt32BE(4);

	if (width !== height || width < ICON_SIDE.min || width > ICON_SIDE.max) {
		return `is ${width} by ${height} pixels; the Claude directory needs a square of ${ICON_SIDE.min} to ${ICON_SIDE.max}`;
	}

	const problem = imageDataProblem(chunks);

	return problem && `is damaged: ${problem}`;
}

/**
 * Checks one marketplace entry against the skill directory it names.
 *
 * A plugin rooted there is read the same way by every host: VS Code and Claude Code load the root
 * `SKILL.md` as its one skill, and `npx skills` still finds the directory through its ordinary
 * `.claude/skills/` scan. What the entry may say is narrow because the readers disagree about the
 * rest. `npx skills` skips a path that does not start with `./`, and VS Code shows the entry's
 * `description` rather than the manifest's, so the two copies are held equal.
 *
 * @param {Record<string, unknown>} entry One element of the marketplace's `plugins` array.
 * @param {string[]} offered Skills an installer may offer, which are the only names allowed.
 * @param {Map<string, Record<string, unknown> | null | undefined>} manifests Each skill's manifest.
 * @param {(file: string, message: string) => void} fail Records one failure.
 */
function checkMarketplaceEntry(entry, offered, manifests, fail) {
	const label = MARKETPLACE_MANIFEST;
	const name = entry?.name;

	if (!offered.includes(name)) {
		fail(label, `lists "${name}", which is not a skill an installer may offer`);

		return;
	}

	if (entry.source !== `./.claude/skills/${name}`) {
		fail(label, `"${name}" must have source "./.claude/skills/${name}", the directory its SKILL.md sits in`);
	}

	for (const key of Object.keys(entry).filter((key) => !ENTRY_KEYS.includes(key))) {
		fail(
			label,
			`"${name}" sets \`${key}\`; an entry carries only ${ENTRY_KEYS.join(', ')}, which every host reads alike`,
		);
	}

	const hasDescription = isText(entry.description);

	if (!hasDescription) {
		fail(label, `"${name}" has no description, which is the text VS Code lists it by`);
	}

	if (!hasRegularReadme(name)) {
		fail(label, `"${name}" has no ${PLUGIN_README} that is a regular file, so its VS Code plugin page is empty`);
	}

	const manifest = manifests.get(name);

	if (manifest === undefined) {
		fail(label, `"${name}" has no ${PLUGIN_MANIFEST} to check its description against`);

		return;
	}

	// `checkPluginManifest` has already reported a manifest that could not be read.
	if (manifest && hasDescription && entry.description !== manifest.description) {
		fail(label, `"${name}" description differs from its ${PLUGIN_MANIFEST}; VS Code shows the entry's copy`);
	}
}
