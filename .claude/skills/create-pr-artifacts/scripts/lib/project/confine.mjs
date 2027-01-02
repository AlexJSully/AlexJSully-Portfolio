// Limits what a project's own commands can reach on this computer: no files of the user, no other program, no window, and
// the internet only where a step needs it.
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative } from 'node:path';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { cacheDir } from '../core/run-state.mjs';

/** The program of macOS that starts another one within limits. */
const SANDBOX = '/usr/bin/sandbox-exec';

/** Programs that open a window, control other programs, or read what the user saved in the keychain. */
const REFUSED_PROGRAMS = ['/usr/bin/open', '/usr/bin/osascript', '/usr/bin/security', '/usr/sbin/screencapture'];

/** Services of macOS that a build or a server needs. Every other one, such as the screen and the clipboard, is refused. */
const SERVICES = [
	'com.apple.FSEvents',
	'com.apple.SystemConfiguration.DNSConfiguration',
	'com.apple.SystemConfiguration.configd',
	'com.apple.bsd.dirhelper',
	'com.apple.diagnosticd',
	'com.apple.logd',
	'com.apple.logd.events',
	'com.apple.system.logger',
	'com.apple.system.notification_center',
	'com.apple.system.opendirectoryd.libinfo',
	'com.apple.system.opendirectoryd.membership',
	'com.apple.trustd',
	'com.apple.trustd.agent',
];

/** Ports of this computer on which a database, Docker, or the debugger of a browser listens, which can hold real data. */
const REFUSED_PORTS = [
	1433, 1521, 2375, 2376, 3306, 5432, 5672, 5984, 6379, 7687, 8086, 9042, 9200, 9222, 9229, 11211, 27017,
];

/** Folders in which other programs keep their files, beside the home folder. */
const REFUSED_FOLDERS = ['/private/tmp', '/private/var/folders', '/Volumes'];

/** Folders beside `bin` that hold the rest of the programs in it. */
const BESIDE_BIN = ['bin', 'lib', 'libexec', 'include', 'conf', 'jmods'];

/** What a program prints when a limit stopped it. */
const STOPPED = /operation not permitted|\bEPERM\b|sandbox[- ]exec|sandbox_apply/i;
const OFFLINE = /\b(?:ENOTFOUND|EAI_AGAIN)\b|could not resolve host|getaddrinfo|network is unreachable|no such host/i;

/** The folders of a run that a command may write to. The rest holds what the user agreed to, and what gets published. */
const OWN_FOLDERS = ['base', 'head', 'home'];

/** Returns text as a value of a profile. */
const quote = (text) => `"${text.replace(/["\\]/g, '\\$&')}"`;

/** Returns a folder without symbolic links, because a limit applies to where a file really is. */
const realFolder = (folder) => (existsSync(folder) ? realpathSync(folder) : folder);

/** Returns whether a path is inside a folder, and is not the folder itself. */
function isBelow(folder, path) {
	const way = relative(folder, path);

	return way !== '' && !way.startsWith('..') && !isAbsolute(way);
}

/**
 * Returns the folders that hold programs inside a folder that is refused otherwise, from the `PATH` and from what version
 * managers name. Of a `bin` folder these are the ones beside it that hold programs too, and never the folder around them.
 */
function programFolders(env, home) {
	const onPath = (env.PATH ?? '')
		.split(delimiter)
		.flatMap((folder) =>
			basename(folder) === 'bin' ? BESIDE_BIN.map((name) => join(dirname(folder), name)) : [folder],
		);
	const managers = [
		'RUSTUP_HOME',
		'PYENV_ROOT',
		'RBENV_ROOT',
		'NODENV_ROOT',
		'GOENV_ROOT',
		'VOLTA_HOME',
		'ASDF_DATA_DIR',
	];

	return [...onPath, ...managers.map((name) => env[name])].filter(
		(folder) =>
			folder &&
			existsSync(folder) &&
			[home, ...REFUSED_FOLDERS].some((refused) => isBelow(refused, realFolder(folder))),
	);
}

/**
 * Writes the limits in the language of `sandbox-exec`. The last rule that fits decides.
 *
 * @param {{ runDir: string, home: string, reads: string[], writes: string[], isOnline: boolean }} limits What is allowed.
 * @returns {string} The profile.
 */
function writeProfile({ runDir, home, reads, writes, isOnline }) {
	const folders = (paths) => paths.map((path) => `(subpath ${quote(realFolder(path))})`).join(' ');
	const own = folders([...OWN_FOLDERS.map((name) => join(runDir, name)), ...writes]);

	return [
		'(version 1)',
		'(allow default)',
		'(deny appleevent-send)',
		'(deny lsopen)',
		`(deny process-exec ${REFUSED_PROGRAMS.map((path) => `(literal ${quote(path)})`).join(' ')})`,
		'(deny mach-lookup)',
		`(allow mach-lookup ${SERVICES.map((name) => `(global-name ${quote(name)})`).join(' ')})`,
		// The parts of one headless browser find each other by such a name.
		'(allow mach-lookup (global-name-regex #"^org\\.chromium\\."))',
		'(deny process-info*)',
		'(allow process-info* (target same-sandbox))',
		'(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
		'(deny signal)',
		'(allow signal (target same-sandbox))',
		`(deny file-read* ${folders([home, ...REFUSED_FOLDERS])})`,
		'(allow file-read-metadata)',
		`(allow file-read* (literal ${quote(runDir)}) ${folders(reads)})`,
		'(deny file-write*)',
		'(allow file-write* (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/(fd|std|ttys)"))',
		`(allow file-read* file-write* ${own})`,
		'(deny network-outbound)',
		...(isOnline
			? [
					'(allow network-outbound (remote ip))',
					'(allow network-outbound (literal "/private/var/run/mDNSResponder"))',
				]
			: ['(allow network-outbound (remote ip "localhost:*"))']),
		`(allow network-outbound (remote unix-socket ${own}))`,
		`(deny network-outbound ${REFUSED_PORTS.map((port) => `(remote ip "localhost:${port}")`).join(' ')})`,
	].join('\n');
}

/**
 * Returns whether this computer can limit what a command reaches.
 *
 * @param {NodeJS.Platform} [platform] The operating system.
 * @returns {boolean} `true` on macOS.
 */
export const canConfine = (platform = process.platform) => platform === 'darwin' && existsSync(SANDBOX);

/**
 * Returns the words to put before a command of the project, so that it runs within limits: it reads and writes only its
 * own files, and reaches only this computer unless it is told otherwise.
 *
 * @param {{ dir: string, unconfined?: boolean, online?: boolean }} run The run, with what the user agreed to.
 * @param {{ isOnline?: boolean, env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform }} [options] Whether it may reach the
 *     internet, the environment that names the user's programs, and the operating system.
 * @returns {string[]} The words, or none when the user agreed to run without limits.
 * @throws {CliError} When this computer has no such limits, and the user did not agree to go without them.
 */
export function limitsOf(run, { isOnline = false, env = process.env, platform } = {}) {
	if (run.unconfined) {
		return [];
	}

	if (!canConfine(platform)) {
		throw new CliError(
			`This computer cannot limit what the project's code reaches. ${askUnconfined(run)}`,
			EXIT.needsApproval,
		);
	}

	const home = realFolder(env.HOME ?? homedir());
	const cache = cacheDir(env);
	const browsers = env.PLAYWRIGHT_BROWSERS_PATH ?? join(home, 'Library', 'Caches', 'ms-playwright');
	const mayDownload = isOnline || Boolean(run.online);
	const profile = writeProfile({
		runDir: realFolder(run.dir),
		home,
		reads: [...programFolders(env, home), cache, browsers],
		writes: mayDownload ? [join(cache, 'npm')] : [],
		isOnline: mayDownload,
	});

	return [SANDBOX, '-p', profile];
}

/** Says what the user has to know before code runs without limits, and the command after a yes. */
const askUnconfined = ({ dir }) =>
	`Ask the user whether to run it without limits, and tell them that it then runs as them: it can read their files, saved credentials and the variables of their running programs, open windows, and use the network. Only after their yes: prepare --run "${dir}" --allow-unconfined`;

/**
 * Throws when a limit seems to be behind a failed command, so that no artifact shows that as a fault of the project.
 *
 * @param {string} shown The command, as a message names it.
 * @param {{ status: number | null, printed: string }} result How it ended, and what it printed.
 * @param {{ dir: string, unconfined?: boolean, online?: boolean }} run The run.
 * @throws {CliError} When it does.
 */
export function requireNoLimit(shown, { status, printed }, run) {
	const reason = status === 0 ? '' : explainLimit(printed, run);

	if (reason) {
		throw new CliError(`${shown} exited with code ${status}. ${reason}`);
	}
}

/**
 * Says which limit stopped a command, and what to ask the user before it is lifted.
 *
 * @param {string} printed What the command printed.
 * @param {{ dir: string, unconfined?: boolean, online?: boolean }} run The run.
 * @returns {string} The text, or an empty one when no limit is behind it.
 */
export function explainLimit(printed, run) {
	if (run.unconfined) {
		return '';
	}

	if (OFFLINE.test(printed) && !run.online) {
		return `It may have needed the internet, which only the install reaches. First look for a way that needs none. Otherwise ask the user whether this project's build and commands may use the internet, naming what for. Only after their yes: prepare --run "${run.dir}" --allow-internet`;
	}

	return STOPPED.test(printed)
		? `It may have been stopped because it reaches outside its own files. First look for a way that does not. ${askUnconfined(run)}`
		: '';
}
