// Plays one situation on both commits, by a command, by requests to the project's server, or on a page, and writes down what
// comes out and which calls were made. Stand-ins play the services that the project calls.
import { captureState, failedStep, locate } from '../browser/capture.mjs';
import { nameThings } from '../browser/scene-setup.mjs';
import { inScene, stopSites } from '../builders/live.mjs';
import { CliError } from '../core/cli-error.mjs';
import { cleanOutput } from '../core/guard.mjs';
import { run as runProgram } from '../core/processes.mjs';
import { alternate } from '../measure/series.mjs';
import { SIDES, appDir, isolatedEnv, requireLocal, servesPage, withFiles } from '../project/workspace.mjs';
import { sizeOf } from '../pull-request/screen.mjs';
import { readCalls } from './read-calls.mjs';
import { StandIns } from './stand-in.mjs';

/** Counted runs of each commit: the fewest, and the most when the budget allows. */
const RUNS = { fewest: 2, most: 3 };

/** The longest that a command may run, and an answer may take. A change can repair one that never ends. */
const COMMAND_LIMIT_MS = 30_000;
const ANSWER_LIMIT_MS = 15_000;

/** How long no call may come in before a server is done, and the longest to wait for that. */
const QUIET_MS = 300;
const QUIET_LIMIT_MS = 5000;

/** The most characters of what comes out that are kept. */
const MAX_TEXT = 100_000;

/** The address of a server on this computer, whose port is another one in every run. */
const LOCAL_ADDRESS = /(https?:\/\/(?:localhost|127\.0\.0\.1)):\d+/g;

/**
 * One situation to play. It has one of `command`, `requests` and `page`.
 *
 * @typedef {object} Case
 * @property {string} title What is played.
 * @property {string} [command] A command line.
 * @property {{ call: string, body?: unknown }[]} [requests] Requests to the project's own server, sent one after another.
 * @property {{ path: string, steps?: import('../browser/capture.mjs').Step[], loads?: string[], colorScheme?: 'light' | 'dark' }} [page] A
 *     page, what is done on it, and what is written down of what it loads beside its requests for data.
 * @property {(import('./stand-in.mjs').Answer & { service: string })[]} [answers] What the services answer in this situation.
 */

/**
 * What came out of one run.
 *
 * @typedef {object} Outcome
 * @property {import('./read-calls.mjs').ReadCall[]} calls The calls.
 * @property {string} text What the command printed, the server answered, or the page shows, without private values.
 * @property {number | null} [exit] Exit code of the command, or `null` when it was stopped for running too long.
 * @property {number[]} [statuses] Status of each answer, or 0 for none.
 * @property {{ title: string, actual?: string }} [failed] The step on the page that could not be done.
 * @property {Buffer} [png] A screenshot of the page.
 * @property {Record<string, boolean>} [visible] Whether each selector that was asked for finds something that is shown.
 * @property {string[]} [blocked] Hosts that the page tried to reach and that nothing plays.
 */

/** Runs a command, and undoes what it did to the files. */
async function playCommand({ run, tidy }, { command }, side) {
	const cwd = appDir(run, side);
	const env = isolatedEnv(run.dir, run.app.env);
	let printed = '';

	requireLocal(command, run.dir, side, run.app.dir);

	const { status } = await tidy(
		() =>
			runProgram(command, [], {
				cwd,
				env,
				shell: true,
				timeoutMs: COMMAND_LIMIT_MS,
				onOutput: (text) => (printed += text),
			}),
		side,
	);

	return { exit: status, text: printed, folders: { [cwd]: '.' }, env };
}

/** Writes an answer as text, with the values of JSON one on each line. */
function layOut(text) {
	try {
		return JSON.stringify(JSON.parse(text), null, 2);
	} catch (error) {
		if (!(error instanceof SyntaxError)) {
			throw error;
		}

		return text;
	}
}

/** Sends one request to the project's server. */
async function send(url, { call, body }) {
	const [method, path] = call.split(' ');
	const isText = typeof body === 'string';

	try {
		const response = await fetch(`${url}${path}`, {
			method,
			redirect: 'manual',
			signal: AbortSignal.timeout(ANSWER_LIMIT_MS),
			...(body === undefined
				? {}
				: {
						body: isText ? body : JSON.stringify(body),
						headers: { 'content-type': isText ? 'text/plain' : 'application/json' },
					}),
		});

		return { status: response.status, text: layOut(await response.text()) };
	} catch (error) {
		const reason =
			error.name === 'TimeoutError'
				? `in ${ANSWER_LIMIT_MS / 1000} seconds`
				: `(${error.cause?.code ?? error.message})`;

		return { status: 0, text: `no answer ${reason}` };
	}
}

/** Waits until a server makes no more calls. */
async function untilQuiet(standIns) {
	const started = performance.now();
	let seen = -1;

	while (performance.now() - started < QUIET_LIMIT_MS) {
		const isOpen = standIns.calls.some(({ end }) => Number.isNaN(end));

		if (!isOpen && standIns.calls.length === seen) {
			return;
		}

		seen = standIns.calls.length;
		await new Promise((done) => setTimeout(done, QUIET_MS));
	}
}

/** Sends the requests to a server that has just started, so that nothing of an earlier run is left in its memory. */
async function playRequests({ live, run, standIns, begin }, { requests }, side) {
	const site = await live.serve(run, side);

	try {
		begin();

		const answers = [];

		for (const request of requests) {
			answers.push(await send(site.url, request));
		}

		await untilQuiet(standIns);

		return {
			statuses: answers.map(({ status }) => status),
			text: answers
				.map(({ status, text }, index) => `${requests[index].call}: ${status || 'no status'}\n${text}`)
				.join('\n\n'),
			env: run.app.env,
		};
	} finally {
		await site.stop();
	}
}

/** Uses a page in a new browser window. */
async function playPage({ live, run, urlOf, standIns, begin }, { page: asked }, side, selectors) {
	const { scene, screen } = run;
	const url = await urlOf(side);

	begin();

	const { page, png, steps, log, status, close } = await captureState(
		live.browser,
		url,
		{
			path: asked.path,
			steps: nameThings(asked.steps, scene?.things),
			colorScheme: asked.colorScheme,
			setup: scene && { ...scene, side },
			onOpen: (opened) => standIns.watch(opened, new URL(url).origin, asked.loads),
		},
		sizeOf(screen),
	);

	try {
		const visible = {};

		for (const selector of selectors) {
			visible[selector] = await locate(page, selector).filter({ visible: true }).first().isVisible();
		}

		return {
			png,
			visible,
			statuses: [status],
			failed: failedStep(steps),
			blocked: log.blocked,
			text: await page.evaluate(() => document.body.innerText),
			env: run.app.env,
		};
	} finally {
		await close();
	}
}

/** Names a call that no answer fits, with what to do. */
function refuseUnknown(calls) {
	const unknown = calls.find(({ isUnknown }) => isUnknown);

	if (unknown) {
		throw new CliError(
			`nothing answers \`${unknown.method} ${unknown.path}\` of "${unknown.service}"; add it to its \`answers\`, as its code or its documentation says that it answers. It was called`,
		);
	}
}

/**
 * Plays a situation on both commits in turn, some times each.
 *
 * @param {import('../builders/live.mjs').Live} live The running application.
 * @param {Case} item The situation.
 * @param {import('./stand-in.mjs').Service[]} [services] The services that stand-ins play.
 * @param {string[]} [selectors] What to look for on the page at the end.
 * @returns {Promise<{ base: Outcome[], head: Outcome[] }>} What came out of each counted run.
 * @throws {CliError} When it cannot be played, or a service gets a call that nothing says how to answer.
 */
export async function runCase(live, item, services = [], selectors = []) {
	const standIns = new StandIns(services);
	const sites = [];

	if (!item.command && !servesPage(live.run)) {
		throw new CliError('the project starts no server; give a `command`, or `app.start`');
	}

	await standIns.start();

	const { app, dir } = live.run;
	const run = { ...live.run, app: { ...app, env: { ...app.env, ...standIns.env } } };
	const started = new Map();
	const urlOf = async (side) => {
		if (!started.has(side)) {
			started.set(side, live.serve(run, side));
			sites.push(started.get(side));
		}

		return (await started.get(side)).url;
	};
	// A server that calls no stand-in is the same one for every artifact.
	const isOwn = Object.keys(standIns.env).length > 0;
	const context = {
		live,
		run,
		standIns,
		begin: () => standIns.begin(item.answers),
		urlOf: isOwn ? urlOf : inScene(live).urlOf,
	};
	const [play] = [item.command && playCommand, item.requests && playRequests, playPage].filter(Boolean);

	try {
		return await withFiles(live.run, SIDES, [], (removeLater, reset) =>
			alternate(RUNS, live.mayContinue, async (side) => {
				const tidy = async (act) => {
					const result = await removeLater(act, side);

					reset(side);

					return result;
				};

				context.begin();

				const { text, folders = {}, env, ...outcome } = await play({ ...context, tidy }, item, side, selectors);
				const calls = readCalls(standIns.calls);

				refuseUnknown(calls);

				const shown = standIns.nameAddresses(text).replace(LOCAL_ADDRESS, '$1');

				return {
					...outcome,
					calls,
					text: cleanOutput(shown, { ...folders, [dir]: '~' }, env)
						.text.trim()
						.slice(0, MAX_TEXT),
				};
			}),
		);
	} finally {
		await stopSites(sites);
		await standIns.stop();
	}
}
