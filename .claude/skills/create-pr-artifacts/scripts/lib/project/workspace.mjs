// Downloads the base and head commits into the run's folder, installs and builds them there, and serves them on
// localhost, within the limits of `confine.mjs`.
import { createHash, randomInt } from 'node:crypto';
import {
	constants,
	copyFileSync,
	createReadStream,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, posix, relative, sep } from 'node:path';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { lock } from '../core/processes/lock.mjs';
import { UNWATCHED } from '../core/processes/memory.mjs';
import { SELF, isAlive } from '../core/processes/process-table.mjs';
import { run, start } from '../core/processes/processes.mjs';
import { cacheDir } from '../core/run-state.mjs';
import { cleanOutput } from '../core/text/guard.mjs';
import { downloadArchive } from '../pull-request/github.mjs';
import { explainLimit, limitsOf } from './confine.mjs';
import { outwardScript } from './detect-app.mjs';

/** The two commits a run compares. */
export const SIDES = ['base', 'head'];

/** The longest an install or a build may take before it counts as stuck. */
const COMMAND_TIMEOUT_MS = 8 * 60_000;

/** The longest a server may take to answer, and one that a demo asks for, which can download what it runs first. */
const READY_TIMEOUT_MS = 60_000;
const REQUIRED_TIMEOUT_MS = 180_000;

/** The ports to pick from. By default no system gives these to a connection, so one stays free until its server starts. */
const PORTS = { first: 20_000, end: 30_000 };

/** How many ports to try before giving up. */
const PORT_TRIES = 50;

/** Variables of the user's environment that are passed on, because a program needs them to start at all. */
const PASSED_THROUGH = [
	'PATH',
	'Path',
	'LANG',
	'LC_ALL',
	'SystemRoot',
	'SYSTEMROOT',
	'ComSpec',
	'COMSPEC',
	'PATHEXT',
	'windir',
];

/**
 * Folders in which a version manager keeps the tools it installed, with the variable that names each. The programs on
 * the `PATH` need them once the home folder is another one.
 */
const TOOLCHAINS = {
	RUSTUP_HOME: '.rustup',
	PYENV_ROOT: '.pyenv',
	RBENV_ROOT: '.rbenv',
	NODENV_ROOT: '.nodenv',
	GOENV_ROOT: '.goenv',
	VOLTA_HOME: '.volta',
	ASDF_DATA_DIR: '.asdf',
};

/** Folders where build tools leave a site that can be served as plain files. */
const STATIC_OUTPUTS = ['out', 'dist', 'build', '_site', 'public'];

const MIME = {
	'.html': 'text/html; charset=utf-8',
	'.htm': 'text/html; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.wasm': 'application/wasm',
};

/** Returns the media type of a file, by its name. */
export function mediaType(path) {
	return MIME[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

/** Returns where one commit's files are. */
export function sideDir(runDir, side) {
	return join(runDir, side);
}

/** Returns the folder of the application in one commit. */
export function appDir({ dir, app }, side) {
	return join(sideDir(dir, side), app.dir);
}

/**
 * Builds the environment that a pull request's code runs in: a home folder of its own, none of the user's
 * tokens or settings, and no browser to open.
 *
 * @param {string} runDir The run's folder.
 * @param {Record<string, string>} [extra] Variables the application needs, holding fake values.
 * @param {NodeJS.ProcessEnv} [source] Environment to take the few passed-through variables from.
 * @returns {NodeJS.ProcessEnv} The complete environment.
 */
export function isolatedEnv(runDir, extra = {}, source = process.env) {
	const home = join(runDir, 'home');
	const temp = join(home, 'tmp');

	mkdirSync(temp, { recursive: true });

	return {
		...Object.fromEntries(PASSED_THROUGH.filter((name) => source[name]).map((name) => [name, source[name]])),
		...toolchains(source),
		HOME: home,
		USERPROFILE: home,
		APPDATA: join(home, 'AppData', 'Roaming'),
		LOCALAPPDATA: join(home, 'AppData', 'Local'),
		TMPDIR: temp,
		TEMP: temp,
		TMP: temp,
		CI: '1',
		NO_COLOR: '1',
		DO_NOT_TRACK: '1',
		NEXT_TELEMETRY_DISABLED: '1',
		ASTRO_TELEMETRY_DISABLED: '1',
		npm_config_cache: join(cacheDir(source), 'npm'),
		npm_config_logs_dir: join(home, 'npm-logs'),
		npm_config_update_notifier: 'false',
		...extra,
		// Development tools read this before they open a page in the user's browser.
		BROWSER: 'none',
	};
}

/** Returns where the user's version managers keep their tools, for those that are installed. */
function toolchains(source) {
	const places = Object.entries(TOOLCHAINS).map(([name, folder]) => [
		name,
		source[name] ?? join(source.HOME ?? homedir(), folder),
	]);

	return Object.fromEntries(places.filter(([, folder]) => existsSync(folder)));
}

/**
 * Reads the npm settings that hold back newly published packages, so that installing a pull request's
 * dependencies keeps the user's own waiting period.
 *
 * @returns {Promise<Record<string, string>>} The settings as environment variables, empty when none is set.
 */
async function releaseAgeSettings() {
	const settings = {};

	for (const name of ['min-release-age', 'before']) {
		const { status, stdout } = await run(`npm config get ${name}`, [], { shell: true });
		const value = stdout.trim();

		if (status === 0 && value && value !== 'null' && value !== 'undefined') {
			settings[`npm_config_${name.replaceAll('-', '_')}`] = value;
		}
	}

	return settings;
}

/** Path of the file that records how preparing one commit went. */
function statusFile(runDir, side) {
	return join(runDir, `${side}.json`);
}

/**
 * Identifies what a commit was prepared with: commands, added files, limits, and Node.js version. A change prepares it
 * again.
 */
function fingerprint({ app, added = [], online, unconfined }) {
	const { dir, installDir, install, build, env } = app;

	return createHash('sha256')
		.update(
			JSON.stringify({
				dir,
				installDir,
				install,
				build,
				env,
				added,
				online,
				unconfined,
				node: process.versions.node,
			}),
		)
		.digest('hex');
}

/**
 * How preparing one commit went.
 *
 * @typedef {object} SideStatus
 * @property {'working' | 'ready' | 'failed'} state Where it stands.
 * @property {string} app Fingerprint of the commands used.
 * @property {string} [reason] Why it failed.
 * @property {number} [reportedBy] Process that a failure was returned to.
 * @property {boolean} [isMissing] Whether it failed because the commit does not have the application's folder.
 * @property {Record<string, number>} [ms] Duration of each step.
 */

/**
 * Reads how preparing one commit went.
 *
 * @param {string} runDir The run's folder.
 * @param {string} side `base` or `head`.
 * @returns {SideStatus | null} The status, or `null` when it has not started.
 */
export function readSide(runDir, side) {
	return existsSync(statusFile(runDir, side)) ? JSON.parse(readFileSync(statusFile(runDir, side), 'utf8')) : null;
}

/** Records how preparing one commit is going. Renaming makes the change whole for a reader in another process. */
function writeSide(runDir, side, status) {
	const file = statusFile(runDir, side);

	writeFileSync(`${file}.new`, JSON.stringify(status));
	renameSync(`${file}.new`, file);
}

/**
 * Downloads, installs and builds one commit. A failure is recorded with the end of the log, never thrown,
 * because the other artifacts do not depend on it.
 *
 * @param {Record<string, any>} state The run.
 * @param {string} side `base` or `head`.
 * @param {typeof downloadArchive} [download] Fetches a commit's archive.
 * @returns {Promise<SideStatus>} The result, which is also saved for other processes.
 */
export async function prepareSide(state, side, download = downloadArchive) {
	const { app, dir: runDir, repo } = state;
	const sha = state[`${side}Sha`];
	const target = sideDir(runDir, side);
	const status = { state: 'working', app: fingerprint(state), ms: {} };

	writeSide(runDir, side, status);

	try {
		const archive = join(runDir, `${side}.tar.gz`);
		const downloaded = join(runDir, `${side}.downloaded`);

		// Each call unpacks the files again, because the output of an earlier build would be measured with the new one.
		if (!existsSync(downloaded)) {
			const started = performance.now();

			await download(repo, sha, archive);
			await extract(archive, target);
			writeFileSync(downloaded, sha);
			status.ms.download = Math.round(performance.now() - started);
		} else {
			await extract(archive, target);
		}

		if (!existsSync(join(target, app.dir))) {
			status.isMissing = true;

			throw new CliError(`the ${side} commit has no folder ${app.dir}`);
		}

		addFiles(join(target, app.dir), state.added ?? [], side);

		const env = { ...isolatedEnv(runDir, app.env), ...(app.install ? await releaseAgeSettings() : {}) };

		for (const [step, command, folder] of [
			['install', app.install, app.installDir],
			['build', app.build, app.dir],
		]) {
			if (command) {
				status.ms[step] = await runStep(state, side, step, command, { folder, env });
			}
		}

		status.state = 'ready';
	} catch (error) {
		if (!(error instanceof CliError)) {
			throw error;
		}

		status.state = 'failed';
		status.reason = error.message;
	}

	writeSide(runDir, side, status);

	return status;
}

/**
 * Unpacks an archive into an empty folder, without the folder that GitHub wraps around the files.
 *
 * @param {string} archive The archive.
 * @param {string} target The folder, whose files are replaced.
 * @throws {CliError} When it does not unpack.
 */
export async function extract(archive, target) {
	rmSync(target, { recursive: true, force: true });
	mkdirSync(target);

	const { status, stderr, missing } = await run('tar', ['-xzf', archive, '-C', target, '--strip-components=1']);

	if (missing) {
		throw new CliError('the `tar` program is not installed');
	}

	if (status !== 0) {
		throw new CliError(`the downloaded archive did not unpack: ${lastLines(stderr, 2)}`);
	}
}

/**
 * Writes the files that the data adds to a commit, never over one of its own. A script that names its interpreter in
 * its first line can be run by its path.
 *
 * @param {string} folder Folder of the application in the commit.
 * @param {{ path: string, text: string }[]} added The files, by their path in that folder.
 * @param {string} side `base` or `head`.
 * @throws {CliError} When the commit has a file of that name, or a link in place of a folder of its path.
 */
function addFiles(folder, added, side) {
	for (const { path, text } of added) {
		const file = join(folder, path);

		if (existsSync(file)) {
			throw new CliError(`the ${side} commit already has a file ${path}, so another one was not added`);
		}

		if (linksOnTheWay(folder, file).length > 0) {
			throw new CliError(`the ${side} commit has a link on the way to ${path}, so no file was added there`);
		}

		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, text, { mode: text.startsWith('#!') ? 0o755 : 0o644 });
	}
}

/** Does something with a path that a running server can remove meanwhile. Returns `undefined` when it is gone. */
function whileThere(act) {
	try {
		return act();
	} catch (error) {
		if (error.code !== 'ENOENT') {
			throw error;
		}

		return undefined;
	}
}

/** Lists every path in a folder, each before what it holds, without the insides of installed packages and of Git. */
function listPaths(folder) {
	const entries = whileThere(() => readdirSync(folder, { withFileTypes: true })) ?? [];

	return entries.flatMap((entry) => {
		const path = join(folder, entry.name);
		const isOpened = entry.isDirectory() && !['node_modules', '.git'].includes(entry.name);

		return [path, ...(isOpened ? listPaths(path) : [])];
	});
}

/** Returns when each file of a folder was last changed, and its size, by its path. Any other path has `null`. */
function scan(folder) {
	const found = listPaths(folder).map((path) => [path, whileThere(() => lstatSync(path))]);

	return new Map(
		found
			.filter(([, stats]) => stats)
			.map(([path, stats]) => [path, stats.isFile() ? `${stats.mtimeMs} ${stats.size}` : null]),
	);
}

/** Returns the links among a path and the folders that lead to it from `root`, which can lead out of it. */
function linksOnTheWay(root, path) {
	const names = relative(root, path).split(sep);
	const ways = names.map((_, index) => join(root, ...names.slice(0, index + 1)));

	return ways.filter((way) => lstatSync(way, { throwIfNoEntry: false })?.isSymbolicLink());
}

/** Copies a file with its times, without using more space where the disk can share it. */
function copyFile(from, to) {
	const { atime, mtime } = statSync(from);

	mkdirSync(dirname(to), { recursive: true });
	copyFileSync(from, to, constants.COPYFILE_FICLONE);
	utimesSync(to, atime, mtime);
}

/** Removes a path. A running server can write into a folder meanwhile, which then takes another try. */
function remove(path) {
	for (let triesLeft = 9; ; triesLeft -= 1) {
		try {
			rmSync(path, { recursive: true, force: true });

			return;
		} catch (error) {
			if (error.code !== 'ENOTEMPTY' || triesLeft === 0) {
				throw error;
			}
		}
	}
}

/** Marks a commit's files as changed by this process, with a new folder that also holds copies of them. */
const markChanged = (runDir, side) => mkdtempSync(join(runDir, `${side}.changed-${SELF.pid}-${SELF.startedAt}-`));

/** Returns the marks of processes that were killed before they could put a commit's files back. */
function abandonedMarks(runDir, side) {
	return readdirSync(runDir)
		.filter((name) => {
			const [, marked, pid, startedAt] = /^(\w+)\.changed-(\d+)-(\d+)-/.exec(name) ?? [];

			return marked === side && !isAlive({ pid: Number(pid), startedAt: Number(startedAt) });
		})
		.map((name) => join(runDir, name));
}

/**
 * Does some work with the data's files in the application's folder, then leaves each commit as it was, so that the same
 * work can be done again. What a running server writes stays, because the server goes on using it.
 *
 * @template T
 * @param {Record<string, any>} state The run.
 * @param {string[]} sides The commits to add the files to.
 * @param {{ path: string, text: string }[]} added The files, by their path in that folder.
 * @param {(removeLater: <R>(act: () => Promise<R>, side: string) => Promise<R>, reset: (side: string) => void) => Promise<T>} work
 *     What to do. It is given a function that does one part of it, whose effects on the files of a commit are undone at the
 *     end, and one that undoes them at once.
 * @returns {Promise<T>} What the work returns.
 * @throws {CliError} When a commit has a file of that name.
 */
export async function withFiles(state, sides, added, work) {
	const made = [];
	const changed = new Set();
	const kept = new Map();
	const marks = new Map();
	const mark = (side) => {
		if (!marks.has(side)) {
			marks.set(side, markChanged(state.dir, side));
		}

		return marks.get(side);
	};
	const track = async (act, side) => {
		const root = sideDir(state.dir, side);
		const before = scan(root);

		try {
			return await act();
		} finally {
			const now = scan(root);

			made.push(...[...now.keys()].filter((path) => !before.has(path)));
			[...before]
				.filter(([path, stamp]) => stamp && now.get(path) !== stamp)
				.forEach(([path]) => changed.add(path));
		}
	};
	const keep = (side) => {
		const root = sideDir(state.dir, side);
		const copy = mark(side);
		const files = scan(root);

		kept.set(side, { root, copy, files });

		for (const [path, stamp] of files) {
			if (stamp) {
				whileThere(() => copyFile(path, join(copy, relative(root, path))));
			}
		}
	};
	const removeLater = async (act, side) => {
		if (!kept.has(side)) {
			keep(side);
		}

		return track(act, side);
	};
	const reset = (side) => {
		if (!kept.has(side)) {
			return;
		}

		const { root, copy, files } = kept.get(side);

		made.filter((path) => path.startsWith(`${root}${sep}`) && !files.has(path)).forEach(remove);
		[...changed]
			.filter((path) => files.has(path))
			.forEach((path) => {
				// The project's code can have put a link there, through which this would write outside the commit.
				linksOnTheWay(root, path).forEach(remove);
				whileThere(() => copyFile(join(copy, relative(root, path)), path));
			});
	};

	try {
		if (added.length > 0) {
			for (const side of sides) {
				mark(side);
				await track(async () => addFiles(appDir(state, side), added, side), side);
			}
		}

		return await work(removeLater, reset);
	} finally {
		[...kept.keys()].forEach(reset);
		[...made, ...marks.values()].forEach(remove);
	}
}

/** Returns the text of every `package.json` in a folder, except those of installed packages and of `skipped`. */
function readManifests(folder, skipped) {
	return listPaths(folder)
		.filter((path) => basename(path) === 'package.json' && path !== skipped && statSync(path).isFile())
		.map((path) => readFileSync(path, 'utf8'));
}

/**
 * Refuses a command that would run a script of this commit that acts outside this computer. Each commit has scripts
 * of its own, so every command is checked where it is about to run.
 *
 * @param {string} command Command line.
 * @param {string} runDir The run's folder.
 * @param {string} side `base` or `head`.
 * @param {string} folder Folder of the commit that the command runs in.
 * @throws {CliError} When it would.
 */
export function requireLocal(command, runDir, side, folder) {
	const root = sideDir(runDir, side);
	const manifest = join(root, folder, 'package.json');
	const script = outwardScript(command, existsSync(manifest) ? readFileSync(manifest, 'utf8') : null, () =>
		readManifests(root, manifest),
	);

	if (script) {
		throw new CliError(
			`\`${command}\` did not run, because the script \`${script}\` of the ${side} commit acts outside this computer`,
		);
	}
}

/** Runs an install or a build, saves its log, and returns how long it took. */
async function runStep(state, side, step, command, { folder, env }) {
	const { dir: runDir } = state;
	const cwd = join(sideDir(runDir, side), folder);

	requireLocal(command, runDir, side, folder);

	const result = await run(command, [], {
		cwd,
		env,
		shell: true,
		limits: limitsOf(state, { isOnline: step === 'install' }),
		timeoutMs: COMMAND_TIMEOUT_MS,
	});
	const place = folder ? `in \`${folder}\`` : 'at the root';
	const log = join(runDir, 'logs', `${side}-${step}.log`);

	writeFileSync(log, `# ${place}\n$ ${command}\n${result.stdout}\n${result.stderr}`);

	if (result.timedOut) {
		throw new CliError(
			`\`${command}\` was stopped after ${COMMAND_TIMEOUT_MS / 60_000} minutes on the ${side} commit`,
		);
	}

	if (result.status !== 0) {
		const clean = (text) => cleanOutput(text, { [cwd]: '.', [runDir]: '~' }, env).text;
		const output = explainFailure({ stdout: clean(result.stdout), stderr: clean(result.stderr) });

		throw new CliError(
			[
				`\`${command}\` failed ${place} of the ${side} commit (log: ${log}):`,
				output,
				explainLimit(`${result.stdout}\n${result.stderr}`, state),
			]
				.filter(Boolean)
				.join('\n'),
		);
	}

	return result.ms;
}

/** Returns the first lines that name an error, wherever they were printed, then the last lines. */
function explainFailure({ stdout, stderr }) {
	const errors = `${stdout}\n${stderr}`
		.split('\n')
		.filter((line) => /error\b/i.test(line) && !/\b0 errors?\b/i.test(line));
	const last = lastLines(stderr.trim() || stdout, 4).split('\n');

	return [...new Set([...errors.slice(0, 4), ...last])].map((line) => line.trim().slice(0, 300)).join('\n');
}

/** Returns the last non-empty lines of a program's output. */
function lastLines(text, count) {
	return text
		.split('\n')
		.filter((line) => line.trim())
		.slice(-count)
		.join('\n');
}

/**
 * Waits until both commits are ready, preparing any that was not started, was prepared with other commands, or has files
 * that a killed process changed. A failure is returned to one process, and the next one tries again, since the cause can
 * be gone. The commits are prepared together only where there is plenty of memory, since a build tool can start a worker
 * for every core.
 *
 * @param {Record<string, any>} state The run.
 * @param {typeof downloadArchive} [download] Fetches a commit's archive.
 * @param {import('../core/processes/memory.mjs').MemoryWatch} [memory] Says how much memory there is.
 * @returns {Promise<Record<string, SideStatus>>} The status of each commit.
 * @throws {CliError} When memory runs low.
 */
export async function ensurePrepared(state, download = downloadArchive, memory = UNWATCHED) {
	const wanted = fingerprint(state);
	const isUsable = (status) =>
		status?.app === wanted &&
		(status.state === 'ready' || (status.state === 'failed' && (status.reportedBy ?? process.pid) === process.pid));
	const ensureSide = async (side) => {
		const release = await lock(join(state.dir, `${side}.lock`));

		try {
			// Whoever held the lock before can have prepared this commit.
			const status = readSide(state.dir, side);
			const abandoned = abandonedMarks(state.dir, side);

			if (isUsable(status) && abandoned.length === 0) {
				return status;
			}

			memory.require();

			const result = await prepareSide(state, side, download);

			abandoned.forEach(remove);

			if (memory.reason()) {
				// The commit is not at fault, so nothing is kept of a failure.
				rmSync(statusFile(state.dir, side));

				throw new CliError(memory.reason(), EXIT.lowMemory);
			}

			if (result.state === 'failed' && !result.reportedBy) {
				writeSide(state.dir, side, { ...result, reportedBy: process.pid });
			}

			return result;
		} finally {
			release();
		}
	};

	if (memory.hasPlenty()) {
		const [base, head] = await Promise.all(SIDES.map(ensureSide));

		return { base, head };
	}

	return { base: await ensureSide('base'), head: await ensureSide('head') };
}

/**
 * A commit being served.
 *
 * @typedef {{ url: string, stop: () => Promise<void> }} Site
 */

/** Finds a built folder that can be served as plain files. */
function builtSite(root, app) {
	return [app.outputDir, ...STATIC_OUTPUTS]
		.filter(Boolean)
		.map((folder) => join(root, folder))
		.find((folder) => existsSync(join(folder, 'index.html')));
}

/**
 * Returns whether both prepared commits have something to serve, which a library or a command-line tool has not.
 *
 * @param {Record<string, any>} state The run.
 * @returns {boolean} Whether {@link serveSide} can serve them.
 */
export function servesPage({ app, dir }) {
	return (
		app.kind === 'static' ||
		Boolean(app.start) ||
		Boolean(app.isServed) ||
		SIDES.every((side) => builtSite(appDir({ app, dir }, side), app))
	);
}

/**
 * Returns the folder that {@link serveSide} serves as plain files.
 *
 * @param {Record<string, any>} state The run.
 * @param {string} side `base` or `head`.
 * @returns {string | null} The folder inside the application's, or `null` when a command serves the page.
 */
export function servedFolder({ app, dir }, side) {
	const root = appDir({ app, dir }, side);
	const built = app.kind === 'static' ? root : (builtSite(root, app) ?? root);

	return app.start ? null : relative(root, built) || '.';
}

/**
 * Serves one prepared commit on localhost, through its own command where it has one and as plain files
 * otherwise. When the command does not answer, a built folder with an `index.html` is served, unless the run
 * `requiresStart`.
 *
 * @param {Record<string, any>} state The run.
 * @param {string} side `base` or `head`.
 * @returns {Promise<Site>} Its address and how to stop it.
 */
export async function serveSide(state, side) {
	const { app, dir: runDir } = state;
	const root = appDir(state, side);
	const built = builtSite(root, app);

	if (!app.start) {
		return serveFolder(join(root, servedFolder(state, side)), {
			singlePage: app.singlePage,
			within: sideDir(runDir, side),
		});
	}

	const port = await freePort();
	const command = app.start.replaceAll('{port}', String(port));

	requireLocal(command, runDir, side, app.dir);

	const env = { ...isolatedEnv(runDir, app.env), PORT: String(port), HOST: '127.0.0.1' };
	const { server, url } = await startOwnServer(
		() => start(command, { cwd: root, env, limits: limitsOf(state) }),
		port,
		state.requiresStart ? REQUIRED_TIMEOUT_MS : READY_TIMEOUT_MS,
	);

	if (url) {
		return { url, stop: server.stop };
	}

	await server.stop();

	if (built && !state.requiresStart) {
		return serveFolder(built, { within: sideDir(runDir, side) });
	}

	const output = cleanOutput(server.output(), { [root]: '.', [runDir]: '~' }, env).text;

	throw new CliError(
		[
			`\`${command}\` did not serve a page on the ${side} commit:`,
			lastLines(output, 6),
			explainLimit(server.output(), state),
		]
			.filter(Boolean)
			.join('\n'),
	);
}

/**
 * Starts a server and finds its address. A port that it only prints can belong to another program of the user, or to
 * the other commit, so the server is stopped once: a port that still answers is not its own and is never used.
 */
async function startOwnServer(launch, port, limitMs) {
	const foreign = new Set();
	let proven = false;

	for (;;) {
		const server = launch();
		const found = await waitUntilReady(server, port, foreign, limitMs);

		if (found === null || found === port || proven) {
			return { server, url: found && `http://localhost:${found}` };
		}

		await server.stop();

		if (await answers(`http://localhost:${found}`)) {
			foreign.add(found);
		} else {
			proven = true;
		}
	}
}

/**
 * Waits for a server to answer, on the port it was given or on one it prints, and returns that port.
 * Returns null when it exits or stays silent for `limitMs`.
 */
async function waitUntilReady(server, port, foreign, limitMs) {
	const deadline = Date.now() + limitMs;

	while (Date.now() < deadline && !server.exited()) {
		const printed = [
			...server.output().matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)/g),
		];
		const ports = [...new Set([port, ...printed.map(([, found]) => Number(found))])];

		for (const candidate of ports.filter((number) => !foreign.has(number))) {
			if (await answers(`http://localhost:${candidate}`)) {
				return candidate;
			}
		}

		await new Promise((done) => setTimeout(done, 200));
	}

	return null;
}

/** Returns whether an address answers with any HTTP response. */
async function answers(url) {
	try {
		const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });

		await response.body?.cancel();

		return true;
	} catch {
		// Nothing listens there yet, or it has not finished its first response.
		return false;
	}
}

/** Returns whether a program listens on a port of a host, as one that a connection reaches does. */
function listens(host, port) {
	const socket = connect({ host, port });

	return new Promise((done) => {
		socket.once('connect', () => done(true));
		// Nothing listens there, or this computer has no such address.
		socket.once('error', () => done(false));
	}).finally(() => socket.destroy());
}

/**
 * Returns whether a server can have a port to itself, also where another one listens on the IPv6 address of `localhost`.
 *
 * @param {number} port The port.
 * @returns {Promise<boolean>} Whether it is free now.
 */
export async function isFree(port) {
	for (const host of ['127.0.0.1', '::1']) {
		if (await listens(host, port)) {
			return false;
		}
	}

	const server = createServer();

	return new Promise((done) => {
		server.once('error', () => done(false));
		server.listen(port, '127.0.0.1', () => server.close(() => done(true)));
	});
}

/** Returns a port that is free now. */
async function freePort() {
	for (let tried = 0; tried < PORT_TRIES; tried += 1) {
		const port = randomInt(PORTS.first, PORTS.end);

		if (await isFree(port)) {
			return port;
		}
	}

	throw new CliError(`no free port was found from ${PORTS.first} to ${PORTS.end - 1}`);
}

/**
 * Returns whether a path is a file inside a folder, also once every link in it is followed.
 *
 * @param {string} root The folder, with no link in its own path.
 * @param {string} path Absolute path.
 * @returns {boolean} Whether it is.
 */
export function isFileInside(root, path) {
	return existsSync(path) && statSync(path).isFile() && realpathSync(path).startsWith(root + sep);
}

/** Returns the decoded path of a requested address, or `null` for an address that is malformed. */
function pathOf(address) {
	try {
		return decodeURIComponent(address.split(/[?#]/)[0]);
	} catch (error) {
		if (error instanceof URIError) {
			return null;
		}

		throw error;
	}
}

/** What a page that is not there says, for the agent that reads it in a result. */
const NOT_FOUND =
	'Not found. No file has this address. When the host of the project answers every address with its first page, "app" needs "singlePage":true beside `serve`.';

/**
 * Serves a folder's files on localhost, and nothing that a link in it leads to outside of the folder it may reach.
 *
 * @param {string} folder Absolute path of the folder.
 * @param {{ singlePage?: boolean, within?: string }} [options] Whether the first page answers an address that names no file,
 *     and the folder around this one that its links may lead into, which is this one itself when left out.
 * @returns {Promise<Site>} Its address and how to stop it.
 */
export async function serveFolder(folder, { singlePage = false, within = folder } = {}) {
	const root = realpathSync(folder);
	const reach = realpathSync(within);
	const server = createServer((request, response) => {
		const requested = join(root, pathOf(request.url) ?? '..');
		const index = join(requested, 'index.html');
		const first = singlePage && !extname(requested) ? [join(root, 'index.html')] : [];
		const file = [requested, index, `${requested}.html`, ...first].find(
			(path) => path.startsWith(root + sep) && isFileInside(reach, path),
		);

		if (!file) {
			response.writeHead(404, { 'content-type': 'text/plain' }).end(NOT_FOUND);

			return;
		}

		const [address, query] = request.url.split(/(?=\?)/);

		// The links of a folder's page start from the folder, which only an address with a slash at its end names.
		if (file === index && !address.endsWith('/')) {
			response.writeHead(302, { location: `./${posix.basename(address)}/${query ?? ''}` }).end();

			return;
		}

		response.writeHead(200, { 'content-type': mediaType(file) });
		createReadStream(file).pipe(response);
	});

	await new Promise((done) => server.listen(0, '127.0.0.1', done));

	return {
		url: `http://localhost:${server.address().port}`,
		stop: () =>
			new Promise((done) => {
				server.close(done);
				server.closeAllConnections();
			}),
	};
}
