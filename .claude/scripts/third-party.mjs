// Checks, without the network, that every package and file of others in a skill is the one that was scanned, and that the
// skill's README names it. `scan-packages.mjs` does the scan.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { isDirectory, isFile } from './file-system.mjs';

/** The file of a skill that lists what others made. */
export const LIST = 'scripts/runtime/third-party.json';

/** The lockfile whose packages the skill installs. */
const LOCK = join(dirname(LIST), 'package-lock.json');

/** The folder with files of others that the skill brings. */
const VENDOR = 'scripts/vendor';

/** What an entry of the list says. */
const FIELDS = ['name', 'version', 'licence', 'url', 'does', 'arrives', 'reaches'];

/** What a folder there also holds: where its files are from, and their licence. */
const ABOUT_VENDOR = ['LICENSE.txt', 'SOURCE.txt'];

const INSTALLED = /^.*node_modules\//;

/**
 * Lists the packages that a lockfile installs.
 *
 * @param {{ packages?: Record<string, { version: string, integrity?: string }> }} lock The lockfile.
 * @returns {{ path: string, name: string, version: string, integrity?: string }[]} The packages with the folder of each,
 *     those that others bring included.
 */
export const lockedPackages = (lock) =>
	Object.entries(lock.packages ?? {})
		.filter(([path]) => path)
		.map(([path, { version, integrity }]) => ({ path, name: path.replace(INSTALLED, ''), version, integrity }));

/** Returns what is wrong with an entry by itself. */
function problemsOfEntry(entry, packages, readme) {
	const name = entry.name ?? 'an entry without a name';
	const missing = FIELDS.filter((field) => !entry[field]);
	const [pin, pinned] = /^(.+)@(.+)$/.exec(entry.pinnedBy ?? '')?.slice(1) ?? [];
	const isLocked = packages.some(({ name: locked, version }) => locked === entry.name && version === entry.version);

	return [
		...(missing.length > 0 ? [`${name} has no ${missing.join(', no ')}`] : []),
		...(/^\d{4}-\d{2}-\d{2}$/.test(entry.scan?.date ?? '') && entry.scan.result
			? []
			: [`${name} was never scanned`]),
		...(entry.integrity && !isLocked ? [`${name} ${entry.version} is not in the lockfile`] : []),
		...(entry.pinnedBy && !packages.some((each) => each.name === pin && each.version === pinned)
			? [`${name} was scanned as ${entry.pinnedBy} brings it, and another version is locked now`]
			: []),
		...(readme.includes(entry.name) && readme.includes(entry.version)
			? []
			: [`README.md does not name ${name} ${entry.version}`]),
	];
}

/**
 * Checks what a skill has from others.
 *
 * @param {string} root The folder of the skill.
 * @returns {string[]} What is wrong, one sentence each. A skill that has nothing from others has nothing wrong.
 */
export function checkThirdParty(root) {
	const read = (path) => (isFile(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null);
	const lock = read(LOCK);
	const packages = lock ? lockedPackages(JSON.parse(lock)) : [];
	const folders = isDirectory(join(root, VENDOR))
		? readdirSync(join(root, VENDOR)).filter((name) => isDirectory(join(root, VENDOR, name)))
		: [];
	const text = read(LIST);

	if (text === null) {
		return packages.length + folders.length > 0 ? [`has packages or files of others, and no ${LIST}`] : [];
	}

	const list = JSON.parse(text);
	const readme = read('README.md') ?? '';

	return [
		...list.flatMap((entry) => problemsOfEntry(entry, packages, readme)),
		...packages
			.filter((each) =>
				list.every(
					({ name, version, integrity }) =>
						name !== each.name || version !== each.version || integrity !== each.integrity,
				),
			)
			.map(
				({ name, version }) => `${name} ${version} is locked, and this version or its checksum was not scanned`,
			),
		...folders
			.filter((folder) => list.every(({ vendor }) => vendor !== folder))
			.map((folder) => `${VENDOR}/${folder} is in no entry`),
		...list
			.filter(({ vendor }) => folders.includes(vendor))
			.flatMap(({ vendor, files = {} }) =>
				readdirSync(join(root, VENDOR, vendor), { recursive: true, withFileTypes: true })
					.filter((entry) => !entry.isDirectory())
					.map((entry) => relative(join(root, VENDOR, vendor), join(entry.parentPath, entry.name)))
					.filter((file) => !Object.hasOwn(files, file) && !ABOUT_VENDOR.includes(file))
					.map((file) => `${VENDOR}/${vendor}/${file} was not scanned`),
			),
		...list.flatMap(({ vendor, files = {} }) =>
			Object.entries(files)
				.filter(([file, sum]) => {
					const path = join(root, VENDOR, vendor, file);

					return !isFile(path) || createHash('sha256').update(readFileSync(path)).digest('hex') !== sum;
				})
				.map(([file]) => `${VENDOR}/${vendor}/${file} is not the file that was scanned`),
		),
	];
}
