// Reads the folder or archive that an input scene shows, from the same files that the demo then uses.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, posix, relative, sep } from 'node:path';
import { CliError } from '../core/cli-error.mjs';
import { run as runProgram } from '../core/processes/processes.mjs';
import { code } from '../core/text/code-span.mjs';
import { cleanOutput } from '../core/text/guard.mjs';
import { isFileInside, sideDir } from '../project/workspace.mjs';

/** How many rows of the list a scene shows, unless the opened files need more, and the most lines of a file. */
const MAX_ROWS = 14;
const MAX_LINES = 16;

/** How many lines stand above the one that matters, unless the file ends soon after it, and the most characters of one. */
const LINES_ABOVE = 5;
const MAX_WIDTH = 110;

/** Folders that no person reads. */
const HIDDEN = ['.git', 'node_modules'];

/** Characters that `tar` takes for a pattern. */
const PATTERN = /[*?[\]\\]/;

/**
 * One row of the list of an input.
 *
 * @typedef {{ path: string, name: string, depth: number, isFolder: boolean }} Row
 */

/**
 * A file of an input, opened.
 *
 * @typedef {object} OpenedFile
 * @property {string} file Its path in the input.
 * @property {number} from Number of its first line shown.
 * @property {string[]} lines The lines shown.
 * @property {number} look Which of these lines matters.
 */

/** Lists the files in a folder, without those in {@link HIDDEN} folders and what links lead to. */
function listFolder(folder) {
	const list = (at) =>
		readdirSync(join(folder, at), { withFileTypes: true }).flatMap((entry) => {
			const path = posix.join(at, entry.name);

			if (entry.isDirectory()) {
				return HIDDEN.includes(entry.name) ? [] : list(path);
			}

			return entry.isFile() ? [path] : [];
		});

	return list('');
}

/** What stands for the folder of a commit in the content of a file, which is another one on each side. */
const COMMIT_FOLDER = '<commit>';

/** Identifies each file in a folder by all that it holds, where the path of its own commit counts as the same on both. */
function identifyFiles(folder, files, root) {
	const own = Buffer.from(root).toString('latin1');

	return new Map(
		files.map((file) => {
			const content = readFileSync(join(folder, file), 'latin1').replaceAll(own, COMMIT_FOLDER);

			return [file, createHash('sha256').update(content, 'latin1').digest('hex')];
		}),
	);
}

/** Identifies each file in an archive, by unpacking it for a moment. */
async function identifyMembers(archive, root) {
	const folder = mkdtempSync(join(tmpdir(), 'input-'));

	try {
		await tar(archive, '-xf', '-C', folder);

		const files = readdirSync(folder, { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll(sep, '/'));

		return identifyFiles(folder, files, root);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** Runs `tar` on an archive, by a name that holds no folder or drive. */
async function tar(archive, option, ...rest) {
	const result = await runProgram('tar', [option, `./${basename(archive)}`, ...rest], { cwd: dirname(archive) });

	if (result.status !== 0) {
		throw new CliError(
			`${code(basename(archive))} is not a folder, and \`tar\` could not read it as an archive. For one file, give its folder as \`path\` and the file in \`open\``,
		);
	}

	return result.stdout;
}

/** Opens an archive: returns the paths of its files, and how to read one of them. */
async function openArchive(archive) {
	const members = (await tar(archive, '-tf')).split(/\r?\n/).filter((member) => member && !member.endsWith('/'));
	const byPath = new Map(members.map((member) => [posix.normalize(member), member]));

	return {
		files: [...byPath.keys()],
		read(file) {
			const member = byPath.get(file);

			if (PATTERN.test(member)) {
				throw new CliError(`${code(file)} has a name that \`tar\` takes for a pattern; show another file`);
			}

			return tar(archive, '-xOf', member);
		},
	};
}

/** Returns the rows of a list of files, folders before what they hold. */
function rowsOf(files) {
	const paths = new Map();

	for (const file of files) {
		const parts = file.split('/');

		parts.forEach((name, depth) => {
			const path = parts.slice(0, depth + 1).join('/');

			paths.set(path, { path, name, depth, isFolder: depth < parts.length - 1 });
		});
	}

	const inOrder = (a, b) => {
		const [left, right] = [a.path.split('/'), b.path.split('/')];
		const at = left.findIndex((part, index) => part !== right[index]);

		return at === -1 ? -1 : (left[at] ?? '').localeCompare(right[at] ?? '');
	};

	return [...paths.values()].sort(inOrder);
}

/**
 * Chooses the rows to show: the opened files with their folders, then what is nearest to the top.
 *
 * @param {string[]} files Every file of the input.
 * @param {string[]} opened The files that are opened.
 * @returns {{ rows: Row[], more: number }} The rows in order, and how many files are not among them.
 */
export function chooseRows(files, opened) {
	const all = rowsOf(files);
	const isNeeded = ({ path }) => opened.some((file) => file === path || file.startsWith(`${path}/`));
	const kept = new Set(all.filter(isNeeded));

	for (const row of all.filter((other) => !isNeeded(other)).sort((a, b) => a.depth - b.depth)) {
		const parent = posix.dirname(row.path);

		if (kept.size < MAX_ROWS && (parent === '.' || [...kept].some(({ path }) => path === parent))) {
			kept.add(row);
		}
	}

	return {
		rows: all.filter((row) => kept.has(row)),
		more: all.filter((row) => !row.isFolder && !kept.has(row)).length,
	};
}

/** Returns a line that fits the scene, with the part that matters in it. */
function fit(line, look) {
	const text = line.replaceAll('\t', '  ');

	if (text.length <= MAX_WIDTH) {
		return text;
	}

	const from = Math.max(0, look ? text.indexOf(look) - 20 : 0);

	return `${from > 0 ? '…' : ''}${text.slice(from, from + MAX_WIDTH - 2)}…`;
}

/** Returns the part of a file around the line that matters. */
function excerptOf(text, { file, look }) {
	if (text.includes('\0') || text.trim() === '') {
		throw new CliError(`${code(file)} is ${text.trim() === '' ? 'empty' : 'not text'}, so a scene cannot show it`);
	}

	const lines = text.trimEnd().split(/\r?\n/);
	const at = lines.findIndex((line) => line.includes(look));

	if (at === -1) {
		throw new CliError(`no line of ${code(file)} that can be shown has ${code(look)}; copy \`look\` from the file`);
	}

	const from = Math.max(0, Math.min(at - LINES_ABOVE, lines.length - MAX_LINES));
	const shown = lines.slice(from, from + MAX_LINES);

	return {
		file,
		from: from + 1,
		lines: shown.map((line, index) => fit(line, index === at - from ? look.replaceAll('\t', '  ') : null)),
		look: at - from,
	};
}

/**
 * Reads what an input scene shows.
 *
 * @param {{ dir: string, app: Record<string, any> }} run The run.
 * @param {{ path: string, open: { file: string, look: string }[] }} scene The folder or archive inside the application's
 *     folder, and the files to open in it, each with text from the line that matters.
 * @param {string} side `base` or `head`.
 * @returns {Promise<{ path: string, rows: Row[], more: number, opened: OpenedFile[], contents: Map<string, string> }>} What
 *     to show, without private values, and in `contents` what identifies all that each file of the input holds.
 * @throws {CliError} When the input, a file in it or a line is missing, or cannot be shown.
 */
export async function readInput(run, { path, open }, side) {
	const root = realpathSync(sideDir(run.dir, side));
	const place = join(root, run.app.dir, path);

	if (!existsSync(place) || !realpathSync(place).startsWith(root + sep)) {
		throw new CliError(`${code(path)} is not in the application's folder of the ${side} commit`);
	}

	const isFolder = statSync(place).isDirectory();
	const { files, read } = isFolder
		? { files: listFolder(place), read: (file) => readFileSync(join(place, file), 'utf8') }
		: await openArchive(place);
	const clean = (text) => cleanOutput(text, { [place]: '.', [run.dir]: '~' }, run.app.env ?? {}).text;
	const wanted = open.map(({ file, look }) => ({ file: posix.normalize(file), look }));
	const opened = [];

	for (const { file, look } of wanted) {
		if (!files.includes(file) || (isFolder && !isFileInside(root, join(place, file)))) {
			throw new CliError(`${code(file)} is not in ${code(path)}`);
		}

		opened.push(excerptOf(clean(await read(file)), { file, look }));
	}

	const { rows, more } = chooseRows(
		files,
		wanted.map(({ file }) => file),
	);

	return {
		path: posix.normalize(path).replace(/\/$/, ''),
		rows: rows.map((row) => ({ ...row, name: clean(row.name) })),
		more,
		opened,
		contents: isFolder ? identifyFiles(place, files, root) : await identifyMembers(place, root),
	};
}
