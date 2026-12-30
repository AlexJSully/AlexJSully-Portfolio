// Reads and searches the two commits as GitHub has them, in folders apart from those in which they are installed and built.
import { existsSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { escapePattern } from '../core/text/guard.mjs';
import { downloadArchive, listFiles as listOnGitHub, readFileAt } from '../pull-request/github.mjs';
import { MAX_FILES, isOwn, listFiles } from './list-files.mjs';
import { extract, isFileInside, sideDir } from './workspace.mjs';

/** Hidden folders that are searched as well. */
const HIDDEN = ['.github'];

/** The largest file that is searched, and the most files that an archive leaves out and GitHub is asked for. */
const MAX_FILE_BYTES = 2_000_000;
const MAX_LEFT_OUT = 50;

/** The fields of a package's manifest that hold an address. */
const ADDRESS_FIELDS = ['homepage', 'repository', 'bugs'];

/**
 * Returns the folder with the files of one commit.
 *
 * @param {string} runDir The run's folder.
 * @param {string} side `base` or `head`.
 * @returns {string} The folder, which exists once something was searched for.
 */
export const commitDir = (runDir, side) => join(runDir, `source-${side}`);

/**
 * What a search found.
 *
 * @typedef {object} Found
 * @property {{ path: string, line: number }[]} places The first line in each file that holds the words.
 * @property {number} searched How many files were read.
 * @property {number} large How many are too large to be read.
 * @property {boolean} isComplete Whether every file of the project's own was looked at.
 */

/**
 * The two commits of a run.
 *
 * @typedef {object} Commits
 * @property {(side: string, path: string) => Promise<string | null>} getFile Reads a file, or returns `null` when the
 *     commit has none of that name.
 * @property {(side: string) => Promise<string[]>} list Returns the paths of the project's own files, in one order.
 * @property {(side: string, words: string) => Promise<Found>} search Finds words that stand on their own in the files.
 * @property {(side: string, address: string) => Promise<boolean>} hasAddress Returns whether a file, or the manifest of a
 *     package that is installed for that commit, holds an address.
 */

/** Unpacks one commit once, from the archive that is there or from one of its own. */
async function unpack(run, side, download) {
	const target = commitDir(run.dir, side);

	if (existsSync(target)) {
		return target;
	}

	const isDownloaded = existsSync(join(run.dir, `${side}.downloaded`));
	const archive = join(run.dir, isDownloaded ? `${side}.tar.gz` : `source-${side}.tar.gz`);

	if (!isDownloaded) {
		await download(run.repo, run[`${side}Sha`], archive);
	}

	await extract(archive, `${target}.new`);
	renameSync(`${target}.new`, target);

	if (!isDownloaded) {
		rmSync(archive);
	}

	return target;
}

/** Returns whether a path is spelled as its folders list it, because some disks also open one with other capitals. */
const isSpelled = (folder, path) =>
	path.split('/').every((name, index, names) => readdirSync(join(folder, ...names.slice(0, index))).includes(name));

/** Returns whether a file holds text, which has no zero byte. */
const isText = (content) => !content.slice(0, 8000).includes('\0');

/** Returns a pattern for an address that is no part of a longer one. */
const addressPattern = (address) =>
	new RegExp(String.raw`${escapePattern(address.replace(/\/$/, ''))}\/?(?![\w\-/?#=&%~+@]|[.:]\w)`);

/** Returns a pattern for words that are no part of a longer name. */
function wordPattern(words) {
	const starts = /^\w/.test(words) ? String.raw`(?<!\w)` : '';
	const ends = /\w$/.test(words) ? String.raw`(?!\w)` : '';

	return new RegExp(`${starts}${escapePattern(words)}${ends}`);
}

/** Returns the addresses in the manifests of the packages that are installed in a folder. */
function installedAddresses(folder) {
	if (!existsSync(folder)) {
		return new Set();
	}

	const names = readdirSync(folder).flatMap((name) =>
		name.startsWith('@') ? readdirSync(join(folder, name)).map((inner) => join(name, inner)) : [name],
	);
	const manifests = names.map((name) => join(folder, name, 'package.json')).filter((file) => existsSync(file));
	const values = manifests.flatMap((file) => {
		const manifest = JSON.parse(readFileSync(file, 'utf8'));

		return ADDRESS_FIELDS.map((field) => manifest[field]?.url ?? manifest[field]);
	});

	return new Set(
		values
			.filter((value) => typeof value === 'string')
			// A manifest names a branch, or a heading of the page, after a number sign.
			.flatMap((value) => [value, value.replace(/#.*$/, '')])
			.map(plainAddress),
	);
}

/**
 * Returns an address as a browser opens it. A manifest can name a repository on GitHub by its owner and name alone, or as
 * Git opens it.
 */
const plainAddress = (address) =>
	address
		.replace(/^(?:github:)?([\w-]+\/[\w.-]+)$/, 'https://github.com/$1')
		.replace(/^(?:(?:git\+)?(?:git|ssh|https?):\/\/)?(?:git@)?github\.com[/:]/, 'https://github.com/')
		.replace(/^git\+/, '')
		.replace(/\.git$/, '')
		.replace(/\/$/, '');

/** Lists the files of one commit that hold code of the project's own, and reads the ones that its archive leaves out. */
async function listAll(run, side, folder, { list, readFile }) {
	const paths = listFiles(folder, HIDDEN);
	const known = new Set(paths);
	const all = await list(run.repo, run[`${side}Sha`]);
	const leftOut = all.filter((path) => isOwn(path, HIDDEN) && !known.has(path));
	const isComplete = paths.length < MAX_FILES && leftOut.length <= MAX_LEFT_OUT;
	const contents = await Promise.all(
		(isComplete ? leftOut : []).map(async (path) => [path, await readFile(run.repo, path, run[`${side}Sha`])]),
	);

	return { paths, others: contents.filter(([, content]) => content !== null), isComplete };
}

/**
 * Opens the two commits of a run. Each is unpacked only when something is searched for in it.
 *
 * @param {Record<string, any>} run The run.
 * @param {object} [services] Replacements for what asks GitHub.
 * @param {typeof readFileAt} [services.readFile] Reads one file.
 * @param {typeof downloadArchive} [services.download] Fetches the archive of a commit.
 * @param {typeof listOnGitHub} [services.list] Lists the files of a commit.
 * @returns {Commits} The commits.
 */
export function openCommits(run, { readFile = readFileAt, download = downloadArchive, list = listOnGitHub } = {}) {
	const kept = new Map();

	/** Does something once for each key. */
	const once = (key, make) => {
		if (!kept.has(key)) {
			kept.set(key, make());
		}

		return kept.get(key);
	};
	const folderOf = (side) => once(`folder ${side}`, () => unpack(run, side, download));
	const listed = (side) =>
		once(`list ${side}`, async () => listAll(run, side, await folderOf(side), { list, readFile }));

	/** Reads every text file of one commit that is not too large, once for all searches. */
	const textsOf = (side) =>
		once(`texts ${side}`, async () => {
			const folder = await folderOf(side);
			const { paths, others, isComplete } = await listed(side);
			const small = paths.filter((path) => statSync(join(folder, path)).size <= MAX_FILE_BYTES);
			const read = small.map((path) => [path, readFileSync(join(folder, path), 'utf8')]);
			const texts = [...read, ...others].filter(([, content]) => isText(content));

			return { texts, large: paths.length - small.length, isComplete };
		});

	/** Searches every file of one commit. */
	const searchFor = async (side, pattern) => {
		const { texts, large, isComplete } = await textsOf(side);
		const places = texts.flatMap(([path, content]) => {
			const index = content.search(pattern);

			return index === -1 ? [] : [{ path, line: content.slice(0, index).split('\n').length }];
		});

		return { places, searched: texts.length, large, isComplete };
	};
	const search = (side, words) => once(`search ${side} ${words}`, () => searchFor(side, wordPattern(words)));
	const searchAddress = (side, address) =>
		once(`search address ${side} ${address}`, () => searchFor(side, addressPattern(address)));
	const addressesOf = (side) =>
		once(`addresses ${side}`, async () =>
			installedAddresses(join(sideDir(run.dir, side), run.app?.installDir ?? '', 'node_modules')),
		);

	return {
		getFile: (side, path) =>
			once(`file ${side} ${path}`, async () => {
				const isThere = existsSync(commitDir(run.dir, side)) || existsSync(join(run.dir, `${side}.downloaded`));
				const folder = isThere ? realpathSync(await folderOf(side)) : null;

				return folder && isFileInside(folder, join(folder, path)) && isSpelled(folder, path)
					? readFileSync(join(folder, path), 'utf8')
					: readFile(run.repo, path, run[`${side}Sha`]);
			}),
		list: async (side) => (await listed(side)).paths.toSorted(),
		search,
		hasAddress: async (side, address) =>
			(await addressesOf(side)).has(plainAddress(address)) ||
			(await searchAddress(side, address)).places.length > 0,
	};
}
