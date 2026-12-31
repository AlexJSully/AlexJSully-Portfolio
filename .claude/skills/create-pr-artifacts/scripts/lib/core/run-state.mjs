// Where a run keeps its files, and how long it has been working.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CliError, EXIT } from './cli-error.mjs';

const STATE_FILE = 'run.json';

/** The limit on a request to publish, which every message that says to publish without asking ends with. */
export const OWN_RULES = 'Where their own agent instructions forbid it or want a yes first, follow those.';

/** After this much work, a run starts nothing optional, which keeps a usual run within 3 to 5 minutes. */
const OPTIONAL_WORK_MS = 5 * 60_000;

/** The most time between two commands that counts as work, so a person's reading time does not. */
const MAX_COUNTED_GAP_MS = 2 * 60_000;

/**
 * Returns the per-user cache folder that holds the browser runtime and the package cache.
 *
 * @param {NodeJS.ProcessEnv} [env] Environment to read; `CREATE_PR_ARTIFACTS_CACHE` overrides the location.
 * @param {NodeJS.Platform} [platform] Operating system, whose convention sets the location.
 * @returns {string} Absolute path, which may not exist yet.
 */
export function cacheDir(env = process.env, platform = process.platform) {
	if (env.CREATE_PR_ARTIFACTS_CACHE) {
		return resolve(env.CREATE_PR_ARTIFACTS_CACHE);
	}

	const base =
		{
			darwin: join(homedir(), 'Library', 'Caches'),
			win32: env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
		}[platform] ??
		env.XDG_CACHE_HOME ??
		join(homedir(), '.cache');

	return join(base, 'create-pr-artifacts');
}

/**
 * Creates a run in a new temporary folder and saves its state there.
 *
 * @param {Record<string, any>} state What `collect` learned about the pull request.
 * @returns {Record<string, any>} The state, with `dir` and the clock's `workedMs` and `lastActiveAt` added.
 */
export function createRun(state) {
	const [owner, name] = state.repo.split('/');
	const prefix = `create-pr-artifacts-${owner}-${name}-${state.number}-`;
	const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
	const run = { ...state, dir, workedMs: 0, lastActiveAt: Date.now() };

	for (const folder of ['draft', 'logs', 'media', 'out', 'records', 'review']) {
		mkdirSync(join(dir, folder));
	}

	saveRun(run);

	return run;
}

/**
 * Reads a run back from its folder.
 *
 * @param {string | undefined} dir The folder `collect` printed.
 * @returns {Record<string, any>} The saved state.
 */
export function loadRun(dir) {
	if (!dir) {
		throw new CliError('--run is required: the folder that `collect` printed.', EXIT.usage);
	}

	const file = join(resolve(dir), STATE_FILE);

	if (!existsSync(file)) {
		throw new CliError(`${dir} is not a run folder. Start again with \`collect <PR>\`.`, EXIT.usage);
	}

	return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * Writes a run's state to its folder.
 *
 * @param {Record<string, any>} run The state to save.
 */
export function saveRun(run) {
	writeFileSync(join(run.dir, STATE_FILE), `${JSON.stringify(run, null, '\t')}\n`);
}

/**
 * Starts counting a command's work, adding the time since the last command up to a limit.
 *
 * @param {Record<string, any>} run The run, updated in place.
 * @param {number} [now] Current time in milliseconds.
 */
export function resumeClock(run, now = Date.now()) {
	run.workedMs += Math.min(now - run.lastActiveAt, MAX_COUNTED_GAP_MS);
	run.lastActiveAt = now;
}

/**
 * Adds all the time since the command began, at its end.
 *
 * @param {Record<string, any>} run The run, updated in place.
 * @param {number} [now] Current time in milliseconds.
 */
export function stopClock(run, now = Date.now()) {
	run.workedMs = clock(run, now).ms;
	run.lastActiveAt = now;
}

/**
 * Returns how long the run has worked, and what that still allows.
 *
 * @param {Record<string, any>} run The run.
 * @param {number} [now] Current time in milliseconds.
 * @returns {{ ms: number, optionalWork: boolean }} The time worked, and whether optional work may start.
 */
export function clock(run, now = Date.now()) {
	const ms = run.workedMs + (now - run.lastActiveAt);

	return { ms, optionalWork: ms < OPTIONAL_WORK_MS };
}

/** The file of a run that holds the words and the choices of whoever makes the artifacts. */
export const DATA = 'data.json';

/**
 * Reads the data file of a run.
 *
 * @param {{ dir: string }} run The run.
 * @returns {{ file: string, text: string, data: any }} Its path, its text, and what it holds.
 * @throws {CliError} When there is no such file, or it is not JSON.
 */
export function readDataFile({ dir }) {
	const file = join(dir, DATA);

	if (!existsSync(file)) {
		throw new CliError(`Write ${file} first, in the form that \`collect\` printed.`, EXIT.usage);
	}

	const text = readFileSync(file, 'utf8');

	try {
		return { file, text, data: JSON.parse(text) };
	} catch (error) {
		throw new CliError(`${file} is not valid JSON: ${error.message}`, EXIT.invalidData);
	}
}
