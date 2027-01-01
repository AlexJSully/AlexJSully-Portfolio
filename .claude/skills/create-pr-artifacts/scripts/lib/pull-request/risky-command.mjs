// Finds what a command could do beyond the project on this computer: change Git or GitHub, open a window, control other
// programs, or reach another computer.
import { readCommandLine } from './forms/command-line.mjs';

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

/** What of `git` only reads. One with `only` reads with such a word after it, and with none unless one is `needed`. */
const GIT_READS = new Map([
	...'blame cat-file check-ignore count-objects describe diff diff-tree for-each-ref grep help log ls-files ls-remote ls-tree merge-base name-rev rev-list rev-parse shortlog show show-ref status version whatchanged'
		.split(' ')
		.map((name) => [name, {}]),
	['branch', { only: /^(?:-a|-r|-v{1,2}|-l|--list|--all|--remotes|--show-current|--contains|--no-contains)$/ }],
	['tag', { only: /^(?:-l|--list|--contains|--points-at)$/ }],
	['remote', { only: /^(?:-v|--verbose|show|get-url)$/ }],
	['reflog', { only: /^show$/ }],
	['stash', { only: /^(?:list|show)$/, needed: true }],
	['worktree', { only: /^list$/, needed: true }],
	['config', { only: /^(?:--get|--get-all|--get-regexp|--list|-l|get|list)$/, needed: true }],
]);

/** Options of `git` before its command that take a value. */
const GIT_TAKES = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'];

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
const GH_SENDS = /^(?:-f|-F|--field|--raw-field|--input)/;

const WINDOW_PROGRAMS =
	/^(?:open|xdg-open|gio|osascript|start|explorer|rundll|sensible-browser|x-www-browser|www-browser|automator|shortcuts|cliclick|xdotool|ydotool|wmctrl|screencapture|safari|browser-use)$/;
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
	/^(?:-X|--request|--method)(?:=?(?!GET|HEAD)\w+)?$|^(?:-d|--data(?:-\w+)?|--json|-F|--form|-T|--upload-file|--post-\w+)/;

/** Programs whose words name scripts of the project, except after a word that runs a program. */
const SCRIPT_RUNNERS = ['npm', 'pnpm', 'yarn', 'bun', 'deno', 'make', 'gmake', 'just', 'task', 'rake'];
const RUNS_PROGRAM = ['exec', 'x', 'dlx'];

/** The name of a file that is code. */
const CODE_FILE =
	/\.(?:[cm]?[jt]sx?|sh|bash|zsh|fish|ps1|bat|cmd|py|rb|pl|php|lua|go|rs|java|kts?|swift|cs|applescript|scpt)$/i;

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

/** Returns whether `git` only reads. */
function readsGit(words) {
	const [command, ...rest] = fromCommand(words, GIT_TAKES);
	const read = GIT_READS.get(command);

	if (command === undefined || words.includes('--help')) {
		return true;
	}

	if (!read?.only) {
		return Boolean(read);
	}

	return rest.length === 0 ? !read.needed : read.only.test(rest[0]);
}

/** Returns whether a request of `gh api` only reads. */
function readsApi(words) {
	const at = words.findIndex((word) => /^(?:-X|--method)/.test(word));
	const method = at === -1 ? null : words[at].replace(/^(?:-X|--method)=?/, '') || words[at + 1];

	if (words.includes('graphql')) {
		const query = words.find((word) => word.startsWith('query='));

		return Boolean(query) && !/^query=@|\bmutation\b/.test(query) && !words.some((word) => /^--input/.test(word));
	}

	return method ? /^(?:GET|HEAD)$/i.test(method) : !words.some((word) => GH_SENDS.test(word));
}

/**
 * Returns whether `gh` only reads with these arguments. Any that is not known counts as a change.
 *
 * @param {string[]} words The arguments.
 * @returns {boolean} Whether it does.
 */
export function readsGitHub(words) {
	const [command, ...rest] = fromCommand(words, GH_TAKES);

	if (words.includes('--help') || GH_READS_ALWAYS.includes(command)) {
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

	return (
		!words.includes('--help') &&
		(command === 'browse' ||
			(command === 'auth' && ['login', 'refresh'].includes(action)) ||
			words.some((word) => /^(?:--web|-w)$/.test(word)))
	);
}

/** The kinds of risk that one program with its words has. */
const BY_PROGRAM = [
	['git', (name, words) => name === 'git' && !readsGit(words)],
	['github', (name, words) => name === 'gh' && !opensGitHub(words) && !readsGitHub(words)],
	[
		'github',
		(name, words) =>
			['curl', 'wget'].includes(name) &&
			words.some((word) => /\bgithub\.com\b/i.test(word)) &&
			words.some((word) => CURL_SENDS.test(word)),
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

/**
 * Returns what a file could do beyond the project once it runs. A file that is no code is only read.
 *
 * @param {string} path Its path.
 * @param {string} text What it holds.
 * @returns {string | null} One of {@link RISKS}, or `null`.
 */
export function riskInText(path, text) {
	const isCode = CODE_FILE.test(path) || text.startsWith('#!');

	return isCode ? (IN_CODE.find(([, pattern]) => pattern.test(text))?.[0] ?? null) : null;
}
