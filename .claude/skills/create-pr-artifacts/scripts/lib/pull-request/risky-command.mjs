// Finds what a command could do beyond the project on this computer: change Git or GitHub, open a window, control other
// programs, or reach another computer.
import { readCommandLine, shellLine } from './forms/command-line.mjs';

/**
 * What each kind of risk does, as a sentence goes on after "it".
 *
 * @type {Record<string, string>}
 */
export const RISKS = {
	git: 'changes a Git repository',
	github: 'changes GitHub',
	window: 'opens a window, signs in, or controls other programs',
	debugging: 'attaches to a running browser',
	admin: 'runs as the administrator',
	remote: 'reaches another computer',
	download: 'runs what it downloads',
	secrets: 'reads saved credentials',
};

/**
 * How a command of `git` reads, when it can also change something.
 *
 * @typedef {object} GitReads
 * @property {string[]} [actions] Words right after it that only read.
 * @property {RegExp} [options] Options that only read.
 * @property {RegExp} [lists] Those of them with which a name is what to look for, and not what to make.
 * @property {RegExp} [skips] Options that can stand before the action.
 * @property {boolean} [isNeeded] Whether one of these has to follow it.
 */

/** Commands of `git` that only read, whatever follows them. */
const GIT_READS_ALWAYS =
	'blame cat-file check-ignore count-objects describe diff diff-tree for-each-ref grep help log ls-files ls-remote ls-tree merge-base name-rev rev-list rev-parse shortlog show show-ref status version whatchanged'.split(
		' ',
	);

/** @type {Map<string, GitReads>} */
const GIT_READS = new Map([
	[
		'branch',
		{
			options:
				/^(?:-[arvlqi]+|--(?:list|all|remotes|verbose|quiet|show-current|ignore-case|(?:no-)?(?:abbrev|color|column|contains|merged)|points-at|sort|format)(?:=.*)?)$/,
			lists: /^(?:-[arvqi]*l[arvqi]*|--(?:list|(?:no-)?(?:contains|merged)|points-at)(?:=.*)?)$/,
		},
	],
	[
		'tag',
		{
			options:
				/^(?:-[li]+|-n\d*|--(?:list|ignore-case|(?:no-)?(?:color|column|contains|merged)|points-at|sort|format)(?:=.*)?)$/,
			lists: /^(?:-i*l[li]*|--(?:list|(?:no-)?(?:contains|merged)|points-at)(?:=.*)?)$/,
		},
	],
	[
		'config',
		{
			actions: ['get', 'list'],
			options:
				/^(?:-[lz]|--(?:get(?:-all|-regexp|-urlmatch)?|list|global|local|system|worktree|show-origin|show-scope|name-only|null|(?:no-)?includes|bool|int|path|(?:type|default)=.*))$/,
			lists: /^(?:-l|--list|--get(?:-all|-regexp|-urlmatch)?)$/,
			isNeeded: true,
		},
	],
	['remote', { actions: ['show', 'get-url'], skips: /^(?:-v|--verbose)$/ }],
	['reflog', { actions: ['show'] }],
	['stash', { actions: ['list', 'show'], isNeeded: true }],
	['worktree', { actions: ['list'], isNeeded: true }],
]);

/** Options of `git` before its command that take a value. */
const GIT_TAKES = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env'];

/** Options of `git` before its command that set which programs it runs. */
const GIT_SETS = /^(?:-c$|--config-env(?:=|$)|--exec-path=)/;

/** Options, by command of `git`, that run a program that the command line or the repository names. */
const GIT_RUNS = new Map([
	...['diff', 'diff-tree', 'log', 'show', 'whatchanged'].map((name) => [name, /^--(?:ext-diff|textconv)$/]),
	...['blame', 'cat-file'].map((name) => [name, /^--textconv$/]),
	['grep', /^(?:-[a-zA-Z]*O|--open-files-in-pager|--textconv)/],
	['ls-remote', /^--upload-pack/],
]);

/** What of `gh` only reads. */
const GH_READS = {
	auth: ['status'],
	cache: ['list'],
	extension: ['list', 'search'],
	gist: ['list', 'view'],
	issue: ['list', 'status', 'view'],
	label: ['list'],
	org: ['list'],
	pr: ['checks', 'diff', 'list', 'status', 'view'],
	'pr-artifact': ['list', 'view'],
	project: ['field-list', 'item-list', 'list', 'view'],
	release: ['list', 'view'],
	repo: ['list', 'view'],
	ruleset: ['check', 'list', 'view'],
	run: ['list', 'view', 'watch'],
	workflow: ['list', 'view'],
};
const GH_READS_ALWAYS = ['help', 'search', 'status', 'version', '--version'];

/** Options of `gh` that can stand before its command, with a value. */
const GH_TAKES = ['-R', '--repo', '--hostname'];

/** Options of `gh api` that send something, which makes the request a change unless another method is named. */
const GH_SENDS = /^(?:-i*[fF]|--field|--raw-field|--input)/;

/** The option of `gh api` that names the method, with a method written onto it. */
const GH_METHOD = /^(?:-i*X|--method(?=$|=))=?(.*)$/s;

/** A word that gives `gh api graphql` its query. */
const GH_QUERY = /^(?:-i*[fF]=?|--(?:raw-)?field=)?query=(.*)$/s;

const WINDOW_PROGRAMS =
	/^(?:open|xdg-open|gio|osascript|start|start-process|invoke-item|explorer|rundll|sensible-browser|x-www-browser|www-browser|automator|shortcuts|cliclick|xdotool|ydotool|wmctrl|screencapture|safari|browser-use)$/;
const BROWSERS =
	/^(?:google[ -]chrome(?:-\w+| canary| for testing)?|chrome|chromium(?:-browser)?|firefox(?:-bin)?|msedge|microsoft[ -]edge|brave(?:[ -]browser)?|opera|vivaldi|arc)$/;
const WINDOW_WORDS =
	/(?:^|\s)(?:--headed|--headless[= ]false|--ui|--auto-open-devtools-for-tabs)(?=\s|$)|\b(?:PWDEBUG|HEADED)=(?!0\b)\w|\bHEADLESS=(?:0|false)\b/i;
const WINDOW_TOOLS = { playwright: /^(?:codegen|open|cr|ff|wk|show-report|show-trace)$/, cypress: /^open$/ };

const DEBUGGING = /--remote-debugging-(?:port|pipe|address)|\b(?:chrome|edge|about):\/\/inspect|connect_?over_?cdp/i;

const DOWNLOAD = String.raw`\b(?:curl|wget|iwr|invoke-webrequest)\b`;
const INTERPRETER = String.raw`(?:\S*/)?(?:(?:ba|z|da|k|fi)?sh|python[\d.]*|node|perl|ruby|php|pwsh|iex)\b`;
const RUNS_DOWNLOAD = new RegExp(
	String.raw`${DOWNLOAD}[^;&\n]*\|\s*(?:sudo\s+)?${INTERPRETER}|${INTERPRETER}[^;&|\n]*(?:\$\(|<\(|\`)\s*${DOWNLOAD}`,
	'i',
);

/** Options of `curl` and `wget` that send something. */
const CURL_SENDS =
	/^(?:-[a-zA-Z]*X|--request|--method)(?:=?(?!GET|HEAD)\w+)?$|^(?:-[a-zA-WY-Z]*[dFT]|--data(?:-\w+)?|--json|--form|--upload-file|--post-\w+)/;

/** An option of `curl` and `wget` whose next word names the method. */
const CURL_METHOD = /^(?:-[a-zA-Z]*X|--request|--method)$/;

/** Programs whose words name scripts of the project, except after a word that runs a program. */
const SCRIPT_RUNNERS = ['npm', 'pnpm', 'yarn', 'bun', 'deno', 'make', 'gmake', 'just', 'task', 'rake'];
const RUNS_PROGRAM = ['exec', 'x', 'dlx'];

/** The name of a file that is code. */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|sh|bash|zsh|fish|ps1|bat|cmd|py|rb|pl|php|lua|go|rs|java|kts?|swift|cs)$/i;

/** The name of a file that a shell runs. */
const SHELL_FILE = /(?:\.(?:sh|bash|zsh|fish|ps1|bat|cmd)|(?:^|\/)[^./]+)$/i;
const SHELL_START = /^#!.*\b(?:ba|z|da|k|fi)?sh\b/;

/** The name of a file that controls other programs. */
const DESKTOP_FILE = /\.(?:applescript|scpt)$/i;

/** Quoted text, which stays, and a comment of a shell. */
const SHELL_COMMENT = /("(?:\\.|[^"\\])*"|'[^']*'|\\.)|(?<![^\s;])#[^\n]*/gs;

/** A call that starts a program from code, in any language, up to its arguments. */
const STARTS = new RegExp(
	[
		String.raw`(?:(?<![\w.$])|\b(?:child_?[Pp]rocess|cp|Bun|pexpect)\.)(?:spawn|exec(?:a|File)?)(?:Sync|Async|Promise)?\s*\(`,
		String.raw`\bsubprocess\.\w+\s*\(`,
		String.raw`\b(?:Popen|popen|check_call|check_output|create_subprocess_(?:exec|shell)|shell_exec|passthru|proc_open)\s*\(`,
		String.raw`(?:(?<![\w.$>])system|\bos\.(?:system|execute))\s*\(`,
		String.raw`\bexec\.Command\s*\(|\bexec\.CommandContext\s*\([^,"]*,`,
		String.raw`\b(?:ProcessBuilder|Process\.Start|Command::new|Deno\.Command|getRuntime\(\)\.exec)\s*\(`,
		String.raw`(?<![\w.$])\$(?=\`)`,
	].join('|'),
	'g',
);

/** One text among the first arguments of a call, also in a list, or as the value of a named argument. */
const TEXT_ARGUMENT = /[\s,[]*(?:\w+\s*=\s*)?[rbfu]{0,2}(["'`])((?:\\.|(?!\1|\\).)*)\1/sy;

/** Risks that code can hold in any language. */
const IN_CODE = [
	['window', /\bheadless["']?\s*[:=]\s*(?:false|0)\b|--headed\b|\bosascript\b|\bxdg-open\b|\bcliclick\b/i],
	['debugging', DEBUGGING],
	['git', /\bgit["',\s]+(?:push|commit|checkout|switch|reset|rebase|stash|tag|clean|restore|cherry-pick)\b/],
	[
		'github',
		/\bgh["',\s]+(?:(?:pr|issue|release|repo)["',\s]+(?!view|list|status|diff|checks)\w+|pr-artifact["',\s]+publish)/,
	],
	['admin', /(?:^|["'`;&|]\s*)sudo\s/m],
	['remote', /[[(]\s*["'](?:ssh|scp|sftp|telnet)["']\s*,/],
	['download', RUNS_DOWNLOAD],
];

/** Returns the words from the command on, without the options before it. */
function fromCommand(words, takes) {
	let index = 0;

	while (words[index]?.startsWith('-') && words[index] !== '--version') {
		index += takes.includes(words[index]) ? 2 : 1;
	}

	return words.slice(index);
}

/** Leaves out where a command writes what it prints, such as `2>/dev/null`. */
const withoutRedirects = (words) =>
	words.filter((word, index) => !/^\d*[<>]/.test(word) && !/^\d*[<>]+$/.test(words[index - 1] ?? ''));

/** Returns whether the words ask for help. `--help` after an option can be the value of that option. */
const asksForHelp = (words) => words.some((word, index) => word === '--help' && !words[index - 1]?.startsWith('-'));

/** Returns whether `git` only reads. One option or word that is not known to read counts as a change. */
function readsGit(words) {
	const written = withoutRedirects(words);
	const [command, ...given] = fromCommand(written, GIT_TAKES);
	const read = GIT_READS.get(command);

	if (command === undefined || asksForHelp(words)) {
		return true;
	}

	const before = written.slice(0, written.length - given.length - 1);

	if (before.some((word) => GIT_SETS.test(word)) || given.some((word) => GIT_RUNS.get(command)?.test(word))) {
		return false;
	}

	if (!read) {
		return GIT_READS_ALWAYS.includes(command);
	}

	const rest = given.filter((word) => !read.skips?.test(word));

	if (rest.length === 0) {
		return !read.isNeeded;
	}

	if (read.actions?.includes(rest[0])) {
		return true;
	}

	const options = rest.filter((word) => word.startsWith('-'));
	const canName = rest.some((word) => read.lists?.test(word));

	return (
		options.every((word) => read.options?.test(word)) &&
		(canName || (options.length === rest.length && !read.isNeeded))
	);
}

/** Returns whether a request of `gh api` only reads. */
function readsApi(words) {
	if (words.includes('graphql')) {
		const queries = words.flatMap((word) => GH_QUERY.exec(word)?.[1] ?? []);

		return (
			queries.length > 0 &&
			queries.every((query) => !/^@|\bmutation\b/.test(query)) &&
			!words.some((word) => word.startsWith('--input'))
		);
	}

	const methods = words.flatMap((word, index) => {
		const found = GH_METHOD.exec(word);

		return found ? [found[1] || (words[index + 1] ?? '')] : [];
	});

	return methods.length > 0
		? methods.every((method) => /^(?:GET|HEAD)$/i.test(method))
		: !words.some((word) => GH_SENDS.test(word));
}

/**
 * Returns whether `gh` only reads with these arguments. Any that is not known counts as a change.
 *
 * @param {string[]} words The arguments.
 * @returns {boolean} Whether it does.
 */
export function readsGitHub(words) {
	const [command, ...rest] = fromCommand(words, GH_TAKES);

	if (asksForHelp(words) || GH_READS_ALWAYS.includes(command)) {
		return true;
	}

	if (command === 'api') {
		return readsApi(rest);
	}

	return Object.hasOwn(GH_READS, command ?? '') && GH_READS[command].includes(fromCommand(rest, GH_TAKES)[0]);
}

/** Returns whether `gh` opens a page in the user's browser, or signs in, with these arguments. */
function opensGitHub(words) {
	const [command, action] = fromCommand(words, GH_TAKES);

	// For `gh run list`, `-w` names a workflow.
	const web = command === 'run' && action === 'list' ? /^--web$/ : /^(?:--web|-w)$/;

	return (
		!asksForHelp(words) &&
		(command === 'browse' ||
			(command === 'auth' && ['login', 'refresh'].includes(action)) ||
			words.some((word) => web.test(word)))
	);
}

/** Returns whether `curl` or `wget` sends something with these words. */
const sendsWithCurl = (words) =>
	words.some(
		(word, index) =>
			CURL_SENDS.test(word) && !(CURL_METHOD.test(word) && /^(?:GET|HEAD)$/i.test(words[index + 1] ?? '')),
	);

/** The kinds of risk that one program with its words has. */
const BY_PROGRAM = [
	['git', (name, words) => name === 'git' && !readsGit(words)],
	['github', (name, words) => name === 'gh' && !opensGitHub(words) && !readsGitHub(words)],
	[
		'github',
		(name, words) =>
			['curl', 'wget'].includes(name) &&
			words.some((word) => /\bgithub\.com\b/i.test(word)) &&
			sendsWithCurl(words),
	],
	[
		'window',
		(name, words) =>
			WINDOW_PROGRAMS.test(name) ||
			(BROWSERS.test(name) && !words.some((word) => /^--?headless(?!=false)/.test(word))) ||
			(name === 'gh' && opensGitHub(words)) ||
			Boolean(WINDOW_TOOLS[name]?.test(words[0])),
	],
	['admin', (name) => ['sudo', 'doas', 'su', 'pkexec', 'runas'].includes(name)],
	[
		'remote',
		(name, words) =>
			['ssh', 'scp', 'sftp', 'telnet'].includes(name) ||
			(name === 'rsync' && words.some((word) => /^[\w.@-]+:/.test(word))),
	],
	['secrets', (name, words) => name === 'security' || (name === 'git' && words.includes('credential'))],
];

/** Returns the programs that one command of a line starts, without the names of the project's own scripts. */
function programsOf({ programs }) {
	return programs.filter((_, index) => {
		const before = programs[index - 1];

		return !before || !SCRIPT_RUNNERS.includes(before.name) || RUNS_PROGRAM.includes(before.words[0]);
	});
}

/**
 * Returns what a command line could do beyond the project on this computer.
 *
 * @param {string} line The command line.
 * @returns {string[]} Names of {@link RISKS}, or none.
 */
export function risksOf(line) {
	const programs = readCommandLine(line).flatMap(programsOf);
	const found = BY_PROGRAM.filter(([, has]) => programs.some(({ name, words }) => has(name, words)));

	return [
		...new Set([
			...found.map(([kind]) => kind),
			...(WINDOW_WORDS.test(line) ? ['window'] : []),
			...(DEBUGGING.test(line) ? ['debugging'] : []),
			...(RUNS_DOWNLOAD.test(line) ? ['download'] : []),
		]),
	];
}

/** Returns the command lines that code gives to the calls that start a program, as far as they are written out. */
function linesInCode(text) {
	return [...text.matchAll(STARTS)].flatMap(({ 0: call, index }) => {
		const words = [];

		TEXT_ARGUMENT.lastIndex = index + call.length;

		for (let found = TEXT_ARGUMENT.exec(text); found; found = TEXT_ARGUMENT.exec(text)) {
			words.push(found[2]);
		}

		const isLine = words.length === 1 || /\s/.test(words[0] ?? '');

		return isLine ? [words[0]] : [shellLine(words)];
	});
}

/**
 * Returns what a file could do beyond the project once it runs. A file that is no code is only read.
 *
 * @param {string} path Its path.
 * @param {string} text What it holds.
 * @returns {string[]} Names of {@link RISKS}, or none.
 */
export function risksInText(path, text) {
	const isShell = text.startsWith('#!') ? SHELL_START.test(text) : SHELL_FILE.test(path);

	if (DESKTOP_FILE.test(path)) {
		return ['window'];
	}

	if (!isShell && !CODE_FILE.test(path) && !text.startsWith('#!')) {
		return [];
	}

	const code = isShell ? text.replace(SHELL_COMMENT, '$1') : text;
	// A recipe of `make` can start with a sign that says how to run it.
	const lines = [...linesInCode(code), ...(isShell ? [code.replace(/^[ \t]*[@+-]+/gm, '')] : [])];

	return [
		...new Set([
			...IN_CODE.filter(([, pattern]) => pattern.test(code)).map(([kind]) => kind),
			...lines.flatMap(risksOf),
		]),
	];
}
