// Works out what a command line runs: the programs, the files that these run or load, and any code written into it.
import { posix } from 'node:path';

/** A variable that is set for one command. */
const ASSIGNMENT = /^[A-Za-z_]\w*=/;

/** What Node.js and the programs that stand in for it take before the file they run. */
const NODE = {
	comment: '//',
	loads: ['-r', '--require', '--import', '--loader', '--experimental-loader', '--preload'],
	inline: ['-e', '--eval', '-p', '--print', '-pe'],
	takes: ['-C', '--conditions', '--env-file', '--env-file-if-exists', '--input-type', '--tsconfig', '--title'],
};
const SHELL = { scripts: /^-[a-z]*c$|^-command$/i, loads: ['--rcfile', '--init-file'] };
const PACKAGE_RUNNER = {
	isByName: true,
	words: ['run', 'run-script', 'exec', 'x', 'dlx', 'tool'],
	takes: ['-p', '--package', '-w', '--workspace', '--prefix', '--dir', '--filter', '--with', '--python'],
};
const TASK_RUNNER = { isByName: true, isOnlyFlags: true, loads: ['-f', '--file', '--makefile', '--justfile'] };
const WRAPPER = { isByName: true, takes: ['-n', '-s', '-k', '-u'], words: /^\d+[smh]?$/ };

/**
 * Programs that run another file or program. `loads` name a file to run first, `inline` holds code, `takes` has a value
 * that is neither, `comment` starts a comment in that code when it is not `#`, and `words` stand before what runs. A
 * runner `isByName` when it takes the name of a program or a script, which is a file only with a slash in it.
 */
const RUNNERS = new Map([
	...['node', 'nodejs', 'tsx', 'ts-node', 'nodemon', 'electron'].map((name) => [name, NODE]),
	['bun', { ...NODE, words: ['run', 'x', 'exec'] }],
	['deno', { ...NODE, words: ['run'], inlineWord: 'eval' }],
	...['npm', 'pnpm', 'yarn', 'npx', 'pnpx', 'bunx', 'uvx', 'uv', 'poetry', 'pipenv', 'pdm', 'bundle', 'pipx'].map(
		(name) => [name, PACKAGE_RUNNER],
	),
	['python', { inline: ['-c'], module: '-m', takes: ['-W', '-X'] }],
	['ruby', { inline: ['-e'], loads: ['-r'], takes: ['-I'] }],
	['perl', { inline: ['-e', '-E'], takes: ['-I', '-M', '-m'] }],
	['php', { comment: '//|#', inline: ['-r'], takes: ['-d', '-c'] }],
	['lua', { comment: '--', inline: ['-e'], loads: ['-l'] }],
	['rscript', { inline: ['-e'] }],
	['go', { words: ['run'], takes: ['-tags', '-C'] }],
	['java', { takes: ['-cp', '-classpath', '--class-path'] }],
	...['bash', 'sh', 'zsh', 'fish', 'dash', 'ksh', 'pwsh', 'powershell'].map((name) => [name, SHELL]),
	...['source', '.'].map((name) => [name, {}]),
	...['make', 'gmake', 'just', 'task', 'rake'].map((name) => [name, TASK_RUNNER]),
	...['env', 'cross-env', 'time', 'timeout', 'nohup', 'sudo', 'exec', 'command', 'xargs'].map((name) => [
		name,
		WRAPPER,
	]),
]);

/** Splits a command line into commands, and each of those into words without their quotes. */
function splitLine(line) {
	const commands = [[]];
	let word = null;
	let quote = null;
	const endWord = () => {
		if (word !== null) {
			commands.at(-1).push(word);
			word = null;
		}
	};

	for (let index = 0; index < line.length; index += 1) {
		const letter = line[index];

		if (quote) {
			if (letter === quote) {
				quote = null;
			} else if (letter === '\\' && quote === '"' && /["\\$`]/.test(line[index + 1] ?? '')) {
				index += 1;
				word += line[index];
			} else {
				word += letter;
			}
		} else if (/["']/.test(letter)) {
			quote = letter;
			word ??= '';
		} else if (letter === '\\' && index + 1 < line.length) {
			index += 1;
			word = (word ?? '') + line[index];
		} else if (/[;&|()`\n]/.test(letter)) {
			endWord();
			commands.push([]);
		} else if (/\s/.test(letter)) {
			endWord();
		} else {
			word = (word ?? '') + letter;
		}
	}

	endWord();

	return commands.filter(({ length }) => length > 0);
}

/** Returns the name of a program without its folder, its version and the ending that Windows adds. */
const nameOf = (word) =>
	word === '.'
		? word
		: posix
				.basename(word)
				.toLowerCase()
				.replace(/\.(?:exe|cmd|bat)$/, '')
				.replace(/(?<=[a-z])[\d.]+$/, '');

const matches = (words, word) => (words instanceof RegExp ? words.test(word) : Boolean(words?.includes(word)));

/**
 * What one command of a line runs.
 *
 * @typedef {object} Run
 * @property {{ name: string, words: string[] }[]} programs Each program, the one that starts another before it, with
 *     what follows it.
 * @property {{ word: string, isFile: boolean }[]} files Everything that is run or loaded, and whether it has to be a file.
 * @property {string[]} variables The variables that are set for it, each with its value.
 * @property {string | null} code The code that is written into the command and that it runs, without its comments and
 *     the text of its strings.
 * @property {string} folder Folder that it runs in, relative to where the line starts.
 */

/** Leaves the comments and the text of strings out of code, but keeps the code that a string holds, as in `${call()}`. */
function bareCode(code, comment = '#') {
	const skipped = new RegExp(
		String.raw`/\*.*?\*/|(?:${comment})[^\n]*|(?<format>\b(?:r?f|fr))?(?<quote>["'\`])(?<text>(?:\\.|(?!\k<quote>).)*)\k<quote>`,
		'gis',
	);

	return code.replace(skipped, (...found) => {
		const { format = '', quote, text } = found.at(-1);

		if (!quote) {
			return '';
		}

		const holes = { '`': /\$\{(.*?)\}/gs, '"': /#\{(.*?)\}/gs };
		const held = [...text.matchAll(format ? /\{(.*?)\}/gs : (holes[quote] ?? /$^/g))];

		return `${format}${quote}${held.map(([, inner]) => ` ${bareCode(inner, comment)} `).join('')}${quote}`;
	});
}

/**
 * Splits an option from a value that is written onto it, such as `--file=a` or `-fa`. Of short options that are written
 * together, such as `-sfa`, only the one with a value counts.
 */
function splitOption(runner, word) {
	if (word.startsWith('--')) {
		return word.split(/=(.*)/s);
	}

	const known = [runner.loads, runner.inline, runner.takes, runner.module].flat();
	const letters = /^-([a-z\d]*)/i.exec(word)?.[1] ?? '';
	const at = known.includes(word) ? -1 : [...letters].findIndex((letter) => known.includes(`-${letter}`));

	return at === -1 ? [word] : [`-${letters[at]}`, word.slice(at + 2) || undefined];
}

/** Reads what a runner is given, notes it in `found`, and returns the words from the program that it starts. */
function readRunner(runner, words, found) {
	for (let index = 0; index < words.length; index += 1) {
		const [flag, value] = splitOption(runner, words[index]);
		const next = () => value ?? words[(index += 1)] ?? '';

		if (matches(runner.loads, flag)) {
			found.files.push({ word: next(), isFile: true });
		} else if (matches(runner.inline, flag) || flag === runner.inlineWord) {
			found.code = bareCode(next(), runner.comment);

			return [];
		} else if (flag.startsWith('<<')) {
			// The lines of a here-document are commands of their own to this reader, so only a here-string has its code.
			found.code = flag.startsWith('<<<') ? bareCode(flag.slice(3) || next(), runner.comment) : '';

			return [];
		} else if (runner.scripts?.test(flag)) {
			found.scripts.push(next());

			return [];
		} else if (flag === runner.module) {
			found.files.push({ word: next().replaceAll('.', '/'), isFile: true });

			return [];
		} else if (matches(runner.takes, flag)) {
			next();
		} else if (!(flag.startsWith('-') || flag === '<' || matches(runner.words, flag) || runner.isOnlyFlags)) {
			return words.slice(index);
		}
	}

	return [];
}

/** Follows one command from the program it names to the one that does the work. */
function follow(command, folder) {
	const found = { programs: [], files: [], variables: [], scripts: [], code: null, folder };
	let isFile = false;

	for (let words = command; words.length > 0;) {
		const start = words.findIndex((word) => !ASSIGNMENT.test(word));

		found.variables.push(...(start === -1 ? words : words.slice(0, start)));

		if (start === -1) {
			break;
		}

		const [program, ...rest] = words.slice(start);
		// After another program, a dot is the folder it runs, and not the shell's `source`.
		const isFolder = program === '.' && found.programs.length > 0;
		const runner = isFolder ? undefined : RUNNERS.get(nameOf(program));

		found.files.push({ word: program, isFile });
		found.programs.push({ name: nameOf(program), words: rest });
		words = runner ? readRunner(runner, rest, found) : [];
		isFile = !runner?.isByName;
	}

	return found;
}

/**
 * Returns what each command of a line runs, also inside a line that is given to a shell.
 *
 * @param {string} line The command line.
 * @param {string} [start] Folder that it starts in.
 * @returns {Run[]} The commands, in order.
 */
export function readCommandLine(line, start = '') {
	const runs = [];
	let folder = start;

	for (const command of splitLine(line)) {
		if (command[0] === 'cd') {
			folder = posix.join(folder, command[1] ?? '');
			continue;
		}

		const { scripts, ...run } = follow(command, folder);

		runs.push(run, ...scripts.flatMap((script) => readCommandLine(script, folder)));
	}

	return runs;
}
