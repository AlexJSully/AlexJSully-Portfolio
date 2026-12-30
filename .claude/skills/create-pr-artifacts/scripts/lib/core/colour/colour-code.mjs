// Finds which words of the code on a page are keywords, strings and so on. The code of a pull request is untrusted, so
// this happens in a process that has no environment, writes nothing, starts nothing, and is stopped when it takes long.
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { run } from '../processes/processes.mjs';
import { runtimeDir } from '../runtime.mjs';

const WORKER = realpathSync(resolve(import.meta.dirname, 'colour-worker.mjs'));

/** The largest file that is coloured, in characters. */
export const MOST_CODE = 300_000;

/** How long the process may take, and how often it starts again without a file that stopped it. */
const TIME_LIMIT_MS = 10_000;
const MOST_STARTS = 3;

/** How much memory the process may use, in megabytes. */
const MOST_MEMORY = 256;

/** Returns the flag with which this version of Node.js limits what a process may do. */
const permissionFlag = () =>
	process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';

/** Returns whether the package that finds the words is installed. */
export const canColour = () => existsSync(join(runtimeDir(), 'node_modules', 'highlight.js'));

/**
 * Finds the words of whole files.
 *
 * @param {{ path: string, text: string }[]} files The files.
 * @param {string} dir A folder for the input of the process.
 * @param {{ timeoutMs?: number, worker?: string }} [options] How long each start may take, and the program that is started.
 * @returns {Promise<{ words: ([number, number, string][] | null)[], problems: string[] }>} For each file, where each word
 *     starts and ends and its kind, or `null` when it stays plain, and why.
 */
export async function readWords(files, dir, { timeoutMs = TIME_LIMIT_MS, worker = WORKER } = {}) {
	const words = files.map(() => null);
	const problems = [];
	const input = join(realpathSync(dir), 'code-to-colour.json');
	const home = realpathSync(runtimeDir());
	let waiting = files.flatMap(({ path, text }, index) => {
		if (text.length > MOST_CODE) {
			problems.push(`${path} is larger than ${MOST_CODE} characters`);
		}

		return text.length > MOST_CODE ? [] : [index];
	});

	for (let start = 1; waiting.length > 0 && start <= MOST_STARTS; start += 1) {
		writeFileSync(input, JSON.stringify(waiting.map((index) => files[index])));

		const { status, stdout, stderr, timedOut } = await run(
			process.execPath,
			[
				permissionFlag(),
				...[worker, input, home].map((path) => `--allow-fs-read=${path}`),
				`--max-old-space-size=${MOST_MEMORY}`,
				worker,
				join(home, 'package.json'),
				input,
			],
			{ cwd: dir, env: {}, timeoutMs },
		);
		const lines = stdout.split('\n').slice(0, -1);

		lines.forEach((line, row) => {
			words[waiting[row]] = JSON.parse(line);
		});

		// The file after the last finished one is what stopped it.
		const [stuck, ...rest] = waiting.slice(lines.length);

		if (stuck !== undefined) {
			const reason = timedOut
				? `it took more than ${timeoutMs / 1000} seconds`
				: `the process ended with ${status}: ${stderr.trim().split('\n').at(-1)}`;

			problems.push(`${files[stuck].path}: ${reason}`);
		}

		waiting = rest;
	}

	rmSync(input, { force: true });

	if (waiting.length > 0) {
		problems.push(
			`${waiting.map((index) => files[index].path).join(', ')}: not tried after ${MOST_STARTS} problems`,
		);
	}

	return { words, problems };
}

/** Returns the words of a whole file that are in one of its lines, counted from where the shown line starts. */
function wordsInLine(words, start, line, shown) {
	const indent = line.length - line.trimStart().length;
	const shift = shown.length - shown.trimStart().length - indent - start;

	return words
		.filter(([from, to]) => to > start + indent && from < start + line.length)
		.map(([from, to, kind]) => [
			Math.max(from, start + indent) + shift,
			Math.min(to, start + line.length) + shift,
			kind,
		]);
}

/**
 * Returns the words of shown lines. The colours come from the whole file, so that a line inside a comment is one, and a
 * line that is not the one of the file, such as one with a hidden value, has none.
 */
function wordsOfLines({ text, line: first }, source, words) {
	const lines = source.split('\n');
	const starts = [];
	let place = 0;

	for (const line of lines) {
		starts.push(place);
		place += line.length + 1;
	}

	place = 0;

	return text.split('\n').flatMap((shown, row) => {
		const index = first - 1 + row;
		const line = lines[index]?.trimEnd() ?? '';
		const start = place;

		place += shown.length + 1;

		return line.trimStart() === shown.trim()
			? wordsInLine(words, starts[index], line, shown).map(([from, to, kind]) => [from + start, to + start, kind])
			: [];
	});
}

/** Writes words as the record keeps them. */
const writeWords = (words) => words.map(([from, to, kind]) => `${from}+${to - from}${kind}`).join(' ');

/**
 * Finds the coloured words of the code that a page shows.
 *
 * @param {import('../../../render/text/code.mjs').Wanted[]} wanted The code.
 * @param {object} services
 * @param {(side: string, path: string) => Promise<string | null>} services.getFile Reads a file of a commit.
 * @param {string} services.dir A folder for the input of the process.
 * @param {typeof readWords} [services.read] Finds the words of whole files.
 * @returns {Promise<{ syntax: Record<string, string>, problems: string[] }>} The words by the key of their code, and what
 *     stays plain because of a limit.
 */
export async function findSyntax(wanted, { getFile, dir, read = readWords }) {
	const nameOf = ({ side, path, within, text }) => JSON.stringify(side ? [side, path] : [path, within ?? text]);
	const sources = new Map();

	for (const code of wanted) {
		const { side, path, within, text } = code;

		if (!sources.has(nameOf(code))) {
			sources.set(nameOf(code), { path, text: side ? await getFile(side, path) : (within ?? text) });
		}
	}

	const names = [...sources.keys()].filter((name) => sources.get(name).text !== null);
	const { words, problems } = await read(
		names.map((name) => sources.get(name)),
		dir,
	);
	const syntax = {};

	for (const code of wanted) {
		const found = words[names.indexOf(nameOf(code))];

		if (found) {
			const shown = code.line ? wordsOfLines(code, sources.get(nameOf(code)).text, found) : found;

			if (shown.length > 0) {
				syntax[code.key] = writeWords(shown);
			}
		}
	}

	return { syntax, problems };
}
