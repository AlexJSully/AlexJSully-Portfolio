// Works out what a command line runs: the programs, the files that these run or load, and any code written into it.
import { posix } from 'node:path';

/** A variable that is set for one command. */
const ASSIGNMENT = /^[A-Za-z_]\w*=/;

/** The folder that a command runs in, as a shell writes it at the start of a path. */
const HERE = /\$(?:PWD|\{PWD\}|INIT_CWD|\{INIT_CWD\}|\(pwd\))\//g;

/** Words of a shell that stand before a command, as part of a condition, a loop or a group. */
const BEFORE_COMMAND = ['if', 'then', 'elif', 'else', 'while', 'until', 'do', '!', '{'];

/** Programs that print the text they are given. */
const PRINTERS = ['echo', 'printf'];

/** Quoted or escaped text of a command line, with what double quotes hold. */
const QUOTED = /'[^']*'|"((?:\\.|[^"\\])*)"|\\./gs;

/** A command that a shell runs inside other text. */
const SUBSTITUTION = /(?<!\\)(?:\$\(((?:[^()]|\([^()]*\))*)\)|`([^`]*)`)/g;

/**
 * How a program that runs another file or program reads what it is given.
 *
 * @typedef {object} Runner
 * @property {string[]} [loads] Options that name a file to run first.
 * @property {string[]} [inline] Options, or a word, before code that it runs.
 * @property {RegExp} [scripts] Options before a command line that it runs.
 * @property {string} [module] The option that names a module to run.
 * @property {string[]} [takes] Options with a value that is none of these.
 * @property {string[] | RegExp} [words] Words that stand before what it runs.
 * @property {string} [comment] What starts a comment in its code, when that is not `#`.
 * @property {boolean} [isByName] Whether it takes the name of a program or a script, which is a file only with a slash in it.
 * @property {boolean} [isOnlyFlags] Whether only its options name files.
 * @property {boolean} [isForFiles] Whether it runs every file that it is given.
 * @property {boolean} [readsInput] Whether it runs the code in its input when it is given no other.
 * @property {boolean} [isLine] Whether its words together are a command line that it runs.
 * @property {RegExp} [before] Options after which the program that it starts is named.
 * @property {number} [operands] How many words stand before that program.
 */

/** What Node.js and the programs that stand in for it take before the file they run. */
const NODE = {
	readsInput: true,
	comment: '//',
	loads: ['-r', '--require', '--import', '--loader', '--experimental-loader', '--preload'],
	inline: ['-e', '--eval', '-p', '--print', '-pe'],
	takes: ['-C', '--conditions', '--env-file', '--env-file-if-exists', '--input-type', '--tsconfig', '--title'],
};
const SHELL = { readsInput: true, scripts: /^-[a-z]*c$|^-command$/i, loads: ['--rcfile', '--init-file'] };
const PACKAGE_RUNNER = {
	isByName: true,
	scripts: /^(?:-c|--call)$/,
	words: ['run', 'run-script', 'exec', 'x', 'dlx', 'tool'],
	takes: ['-p', '--package', '-w', '--workspace', '--prefix', '--dir', '--filter', '--with', '--python'],
};
const TASK_RUNNER = { isByName: true, isOnlyFlags: true, loads: ['-f', '--file', '--makefile', '--justfile'] };
const TEST_RUNNER = {
	isForFiles: true,
	loads: ['-r', '--require', '-c', '--config'],
	takes: ['-t', '--testNamePattern', '-g', '--grep', '-k', '-m', '-p', '--project', '--reporter'],
	words: ['run', 'test', 'watch'],
};
const WRAPPER = {
	isByName: true,
	takes: ['-n', '-s', '-k', '-u', '-I', '--signal', '--kill-after', '--adjustment'],
	words: /^\d+[smh]?$/,
};

/** @type {Map<string, Runner>} */
const RUNNERS = new Map([
	...['node', 'nodejs', 'tsx', 'ts-node', 'nodemon', 'electron'].map((name) => [name, NODE]),
	['bun', { ...NODE, words: ['run', 'x', 'exec'] }],
	['deno', { ...NODE, words: ['run'], inline: [...NODE.inline, 'eval'] }],
	...['npm', 'pnpm', 'yarn', 'npx', 'pnpx', 'bunx', 'uvx', 'uv', 'poetry', 'pipenv', 'pdm', 'bundle', 'pipx'].map(
		(name) => [name, PACKAGE_RUNNER],
	),
	['python', { readsInput: true, inline: ['-c'], module: '-m', takes: ['-W', '-X'] }],
	['ruby', { readsInput: true, inline: ['-e'], loads: ['-r'], takes: ['-I'] }],
	['perl', { readsInput: true, inline: ['-e', '-E'], takes: ['-I', '-M', '-m'] }],
	['php', { readsInput: true, comment: '//|#', inline: ['-r'], takes: ['-d', '-c'] }],
	['lua', { readsInput: true, comment: '--', inline: ['-e'], loads: ['-l'] }],
	['rscript', { inline: ['-e'] }],
	[
		'go',
		{
			words: ['run', 'test'],
			takes: ['-tags', '-C', '-bench', '-benchtime', '-count', '-cpu', '-run', '-timeout'],
		},
	],
	['java', { takes: ['-cp', '-classpath', '--class-path'] }],
	...['bash', 'sh', 'zsh', 'fish', 'dash', 'ksh', 'pwsh', 'powershell'].map((name) => [name, SHELL]),
	...['source', '.'].map((name) => [name, {}]),
	...['make', 'gmake', 'just', 'task', 'rake'].map((name) => [name, TASK_RUNNER]),
	...['jest', 'vitest', 'mocha', 'ava', 'playwright', 'pytest', 'rspec', 'phpunit'].map((name) => [
		name,
		TEST_RUNNER,
	]),
	...'env cross-env time timeout nohup sudo doas exec command xargs nice setsid watch'
		.split(' ')
		.map((name) => [name, WRAPPER]),
	['ionice', { isByName: true, takes: ['-c', '-n'] }],
	['stdbuf', { isByName: true, takes: ['-i', '-o', '-e'] }],
	['caffeinate', { isByName: true, takes: ['-t', '-w'] }],
	['flock', { isByName: true, scripts: /^(?:-c|--command)$/, takes: ['-w', '--timeout', '-E'], operands: 1 }],
	['find', { isByName: true, before: /^-(?:exec|execdir|ok|okdir)$/ }],
	['eval', { isLine: true }],
]);

/**
 * Splits a command line into commands, each with its words without their quotes and from its program on, and whether it
 * reads what the one before it prints.
 */
function splitLine(line) {
	const commands = [{ words: [], isPiped: false }];
	let word = null;
	let quote = null;
	const endWord = () => {
		if (word !== null) {
			commands.at(-1).words.push(word);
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
		} else if (letter === '\\' && line[index + 1] === '\n') {
			index += 1;
		} else if (letter === '\\' && index + 1 < line.length) {
			index += 1;
			word = (word ?? '') + line[index];
		} else if (letter === '&' && (word?.endsWith('>') || line[index + 1] === '>')) {
			word = (word ?? '') + letter;
		} else if (/[;&|()`\n]/.test(letter)) {
			const [operator] = /^(?:\|[|&]|&&|.)/s.exec(line.slice(index));

			endWord();
			commands.push({ words: [], isPiped: ['|', '|&'].includes(operator) });
			index += operator.length - 1;
		} else if (letter === '<' && word === null && line[index + 1] !== '<') {
			commands.at(-1).words.push(letter);
		} else if (/\s/.test(letter)) {
			endWord();
		} else {
			word = (word ?? '') + letter;
		}
	}

	endWord();

	return commands
		.map(({ words, isPiped }) => {
			const start = words.findIndex((held) => !BEFORE_COMMAND.includes(held));

			return { words: start === -1 ? [] : words.slice(start), isPiped };
		})
		.filter(({ words }) => words.length > 0);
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
		String.raw`/\*.*?\*/|(?:${comment})[^\n]*|(?<format>\b(?:r?f|fr))?(?<quote>["'\`])(?<text>(?:\\.|(?!\k<quote>|\\).)*)\k<quote>`,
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
	if (runner.isLine) {
		found.scripts.push(words.join(' '));

		return [];
	}

	if (runner.before) {
		const at = words.findIndex((word) => runner.before.test(word));

		return at === -1 ? [] : words.slice(at + 1);
	}

	let operands = runner.operands ?? 0;

	for (let index = 0; index < words.length; index += 1) {
		const [flag, value] = splitOption(runner, words[index]);
		const next = () => value ?? words[(index += 1)] ?? '';

		if (matches(runner.loads, flag)) {
			found.files.push({ word: next(), isFile: true });
		} else if (matches(runner.inline, flag)) {
			found.code = bareCode(next(), runner.comment);

			return [];
		} else if (flag.startsWith('<<')) {
			// The lines of a here-document are commands of their own to this reader, so only a here-string has its code.
			const text = flag.startsWith('<<<') ? flag.slice(3) || next() : '';

			found.code = bareCode(text, runner.comment);

			if (runner.scripts) {
				found.scripts.push(text);
			}

			return [];
		} else if (runner.scripts?.test(flag)) {
			found.scripts.push(next());

			return [];
		} else if (flag === runner.module) {
			const module = next();

			if (RUNNERS.has(module)) {
				return [module, ...words.slice(index + 1)];
			}

			found.files.push({ word: module.replaceAll('.', '/'), isFile: true });

			return [];
		} else if (matches(runner.takes, flag)) {
			next();
		} else if (!(flag.startsWith('-') || flag === '<' || matches(runner.words, flag) || runner.isOnlyFlags)) {
			if (operands > 0) {
				operands -= 1;
			} else if (!runner.isForFiles) {
				return words.slice(index);
			} else {
				found.files.push({ word: flag, isFile: true });
			}
		}
	}

	found.runsInput = Boolean(runner.readsInput);

	return [];
}

/** Follows one command from the program it names to the one that does the work. */
function follow(command, folder) {
	const found = { programs: [], files: [], variables: [], scripts: [], code: null, runsInput: false, folder };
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
 * Adds to a run what the commands before it in its pipeline give it to run: the files that they name, or a printed text.
 * Returns the command lines that a shell gets that way.
 */
function addInput(run, pipeline) {
	const [printer, ...text] = pipeline.at(-1) ?? [];

	const given = pipeline.flatMap(([, ...words]) => words).filter((word) => !/^-|[<>]/.test(word));

	run.files.push(...given.map((word) => ({ word, isFile: true })));

	if (!PRINTERS.includes(printer)) {
		return [];
	}

	const runner = RUNNERS.get(run.programs.at(-1).name);

	run.code ??= bareCode(text.join(' '), runner.comment);

	if (runner !== SHELL) {
		return [];
	}

	const start = text.findIndex((word) => !word.startsWith('-'));

	return start === -1
		? []
		: [
				text
					.slice(start)
					.join(' ')
					.replaceAll(String.raw`\n`, '\n'),
			];
}

/** Returns the command lines that a shell runs inside the double quotes of a line. */
const substitutionsIn = (line) =>
	[...line.matchAll(QUOTED)].flatMap(([, held = '']) =>
		[...held.matchAll(SUBSTITUTION)].map(([, inner, ticked]) => inner ?? ticked),
	);

/**
 * Writes the words of a command as a command line, with quotes around those that a shell would not keep whole.
 *
 * @param {string[]} words The program and its arguments.
 * @returns {string} The line.
 */
export const shellLine = (words) =>
	words
		.map((word) => String(word))
		.map((word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`))
		.join(' ');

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
	let pipeline = [];

	for (const { words, isPiped } of splitLine(line.replace(HERE, ''))) {
		if (words[0] === 'cd') {
			folder = posix.join(folder, words[1] ?? '');
			continue;
		}

		const { scripts, runsInput, ...run } = follow(words, folder);

		pipeline = isPiped ? pipeline : [];

		if (runsInput) {
			scripts.push(...addInput(run, pipeline));
		}

		pipeline.push(words);

		runs.push(run, ...scripts.flatMap((script) => readCommandLine(script, folder)));
	}

	return [...runs, ...substitutionsIn(line).flatMap((held) => readCommandLine(held, start))];
}
