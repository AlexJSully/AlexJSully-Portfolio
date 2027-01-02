// Runs other programs without blocking, and stops everything a program started.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const IS_WINDOWS = process.platform === 'win32';

/** How long a stopped process may take to exit before it is killed outright. */
const STOP_GRACE_MS = 3000;

/** The most characters kept of what a long-running program prints. */
const MOST_OUTPUT = 2_000_000;

/** Children that have not been seen to stop, together with everything they started. */
const live = new Set();

/** What is told about the children each time that one starts or stops. */
const listeners = new Set();

/** Tells every listener which children there are, each with when it started. */
function tellListeners() {
	const children = [...live].filter(({ pid }) => pid).map(({ pid, startedAt }) => ({ pid, startedAt }));

	listeners.forEach((listen) => listen(children));
}

/**
 * Tells a listener which children there are, now and each time that one starts or stops.
 *
 * @param {(children: import('./process-table.mjs').Identity[]) => void} listen The listener.
 * @returns {() => void} How to stop telling it.
 */
export function onChildren(listen) {
	listeners.add(listen);
	tellListeners();

	return () => listeners.delete(listen);
}

/**
 * Starts a child, and makes sure that it does not outlive this process. With `limits`, the words of the program that sets
 * them come first.
 */
function launch(command, args, { limits = [], ...options }) {
	if (limits.length > 0) {
		const [program, ...words] = limits;
		const inside = options.shell ? ['/bin/sh', '-c', command] : [command, ...args];

		return launch(program, [...words, ...inside], { ...options, shell: false });
	}

	if (process.listenerCount('exit', killAll) === 0) {
		process.on('exit', killAll);

		for (const [signal, code] of Object.entries({ SIGHUP: 129, SIGINT: 130, SIGTERM: 143 })) {
			process.on(signal, () => process.exit(code));
		}
	}

	const child = spawn(command, args, { ...options, detached: !IS_WINDOWS, windowsHide: true });

	child.startedAt = Date.now();
	live.add(child);
	tellListeners();

	return child;
}

/** Kills everything that this process started and that is still running, without waiting. */
export function killAll() {
	for (const child of live) {
		if (child.pid) {
			killTree(child);
		}
	}
}

/** Kills a child and everything it started, without waiting. */
function killTree({ pid }) {
	if (IS_WINDOWS) {
		spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
	} else {
		signalGroup(pid, 'SIGKILL');
	}
}

/**
 * What a finished program returned.
 *
 * @typedef {object} RunResult
 * @property {number | null} status Exit code, or `null` when it was killed or never started.
 * @property {string} stdout Everything written to stdout, empty when it went to a file.
 * @property {string} stderr Everything written to stderr.
 * @property {boolean} missing Whether the program is not installed.
 * @property {boolean} timedOut Whether it was stopped for running too long.
 * @property {number} ms Wall-clock duration in milliseconds, without the wait for what it left running.
 */

/**
 * Runs a program to completion. A failure is reported in the result, never thrown, so the caller
 * decides what it means.
 *
 * @param {string} command Program name, or a whole command line when `shell` is set.
 * @param {string[]} args Arguments, unused with `shell`.
 * @param {object} [options]
 * @param {string} [options.cwd] Working directory.
 * @param {NodeJS.ProcessEnv} [options.env] Complete environment; the current one when left out.
 * @param {boolean} [options.shell] Runs `command` through the system shell.
 * @param {string[]} [options.limits] Words of a program that limits what `command` reaches, which come before it.
 * @param {string} [options.stdoutFile] Writes stdout to this file as raw bytes.
 * @param {number} [options.timeoutMs] Stops the program and its children after this long.
 * @param {(text: string, stream: 'stdout' | 'stderr') => void} [options.onOutput] Receives output as it arrives.
 * @returns {Promise<RunResult>} The result.
 */
export async function run(command, args = [], options = {}) {
	const { cwd, env, shell = false, limits, stdoutFile, timeoutMs, onOutput } = options;
	const started = performance.now();
	const child = launch(command, shell ? [] : args, {
		cwd,
		env,
		shell,
		limits,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	const output = { stdout: '', stderr: '' };
	const file = stdoutFile ? createWriteStream(stdoutFile) : null;
	let timedOut = false;

	for (const stream of file ? ['stderr'] : ['stdout', 'stderr']) {
		child[stream].setEncoding('utf8');
		child[stream].on('data', (text) => {
			output[stream] += text;
			onOutput?.(text, stream);
		});
	}

	if (file) {
		child.stdout.pipe(file);
	}

	// Something the program left running can hold its output open, and would keep this waiting.
	let leftover;
	let ended;

	child.once('exit', () => {
		ended = performance.now();
		leftover = setTimeout(() => {
			void stopTree(child);
			child.stdout.destroy();
			child.stderr.destroy();
		}, STOP_GRACE_MS);
	});

	const timer = timeoutMs
		? setTimeout(() => {
				timedOut = true;
				void stopTree(child);
			}, timeoutMs)
		: null;

	const { status, missing } = await new Promise((resolve) => {
		child.once('error', (error) => {
			output.stderr += error.message;
			resolve({ status: null, missing: error.code === 'ENOENT' });
		});
		child.once('close', (code) => resolve({ status: code, missing: false }));
	});

	clearTimeout(timer);
	clearTimeout(leftover);
	await stopTree(child);

	if (file) {
		file.end();
		await finished(file);
	}

	// A program can catch the signal and still end with exit code 0.
	return {
		status: timedOut ? null : status,
		...output,
		missing,
		timedOut,
		ms: Math.round((ended ?? performance.now()) - started),
	};
}

/**
 * A long-running program.
 *
 * @typedef {object} RunningProcess
 * @property {() => string} output The last of what it has printed so far, stdout and stderr together.
 * @property {() => boolean} exited Whether it has stopped.
 * @property {() => Promise<void>} stop Stops it and everything it started.
 */

/**
 * Starts a command line and returns at once.
 *
 * @param {string} commandLine Command to run through the system shell.
 * @param {{ cwd: string, env: NodeJS.ProcessEnv, limits?: string[] }} options Working directory, complete environment, and
 *     the words of a program that limits what the command reaches.
 * @returns {RunningProcess} A handle on the process.
 */
export function start(commandLine, { cwd, env, limits }) {
	const child = launch(commandLine, [], { cwd, env, limits, shell: true });
	let output = '';

	for (const stream of [child.stdout, child.stderr]) {
		stream.setEncoding('utf8');
		stream.on('data', (text) => {
			output = (output + text).slice(-MOST_OUTPUT);
		});
	}

	child.once('error', (error) => {
		output += error.message;
	});

	return {
		output: () => output,
		exited: () => child.exitCode !== null || child.signalCode !== null,
		stop: () => stopTree(child),
	};
}

/**
 * Stops a process and every process it started, waiting for them to exit. Each child here leads its own process
 * group, so the signal reaches what the child left behind even once the child itself has exited.
 *
 * @param {import('node:child_process').ChildProcess} child The process to stop.
 */
async function stopTree(child) {
	const isRunning = () => child.exitCode === null && child.signalCode === null;

	if (child.pid && (!IS_WINDOWS || isRunning())) {
		await stopLeader(child.pid);
	}

	live.delete(child);
	tellListeners();
}

/**
 * Stops a process that leads its own group, and every process it started, waiting for them to exit.
 *
 * @param {number} pid The process.
 */
export async function stopLeader(pid) {
	if (IS_WINDOWS) {
		killTree({ pid });
	} else if (signalGroup(pid, 'SIGTERM')) {
		const deadline = Date.now() + STOP_GRACE_MS;

		while (signalGroup(pid, 0) && Date.now() < deadline) {
			await sleep(20);
		}

		signalGroup(pid, 'SIGKILL');
	}
}

/**
 * Signals a process group, where the signal 0 only asks whether it is there.
 *
 * @param {number} pid Process that leads the group.
 * @param {NodeJS.Signals | 0} signal The signal.
 * @returns {boolean} `false` when nothing is left of the group, which macOS reports as `EPERM` until its last
 *     process has been cleaned up.
 */
function signalGroup(pid, signal) {
	try {
		return process.kill(-pid, signal);
	} catch (error) {
		if (error.code !== 'ESRCH' && error.code !== 'EPERM') {
			throw error;
		}

		return false;
	}
}
