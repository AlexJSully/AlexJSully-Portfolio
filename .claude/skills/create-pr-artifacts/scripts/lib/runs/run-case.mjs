// Plays one situation on both commits, by a command, by requests to the project's server, or on a page, and writes down what
// comes out and which calls were made. Stand-ins play the services that the project calls.
import { setTimeout as sleep } from 'node:timers/promises';
import { captureState, failedStep, locate } from '../browser/capture.mjs';
import { nameThings } from '../browser/scene-setup.mjs';
import { inScene, pagesOf, startedWith } from '../builders/live.mjs';
import { CliError } from '../core/cli-error.mjs';
import { run as runProgram } from '../core/processes/processes.mjs';
import { cleanOutput, withoutPort } from '../core/text/guard.mjs';
import { alternate } from '../measure/series.mjs';
import { limitsOf, requireNoLimit } from '../project/confine.mjs';
import { SIDES, appDir, isolatedEnv, requireLocal, servesPage, withFiles } from '../project/workspace.mjs';
import { commandOn } from '../pull-request/forms/checker.mjs';
import { sizeOf } from '../pull-request/screen.mjs';
import { personalIn, requireSynthetic } from '../pull-request/synthetic-data.mjs';
import { isFailed, readCalls } from './read-calls.mjs';
import { StandIns } from './stand-in.mjs';

/** Counted runs of each commit: the fewest, and the most when the budget allows. */
const RUNS = { fewest: 3, most: 5 };

/** The longest that a command may run, and an answer may take. A change can repair one that never ends. */
const COMMAND_LIMIT_MS = 30_000;
const ANSWER_LIMIT_MS = 15_000;

/**
 * How long no call may come in before a server is done, also after one that failed, which a program can wait to repeat. The
 * last is the longest to wait for that.
 */
const QUIET_MS = 300;
const QUIET_AFTER_FAILURE_MS = 3000;
const QUIET_LIMIT_MS = 10_000;

/** How long to wait before looking at the calls again. */
const LOOK_MS = 50;

/** The most characters of what comes out that are kept. */
const MAX_TEXT = 100_000;

/**
 * One situation to play. It has one of `command`, `requests` and `page`.
 *
 * @typedef {object} Case
 * @property {string} title What is played.
 * @property {string | { before: string, after: string }} [command] A command line, or one for each commit.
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

/**
 * Leaves what no page shows out of what both commits did: the screenshots, and the whole text that each call sends.
 *
 * @template {{ base: { outcome: Outcome }, head: { outcome: Outcome } }} Sides
 * @param {Sides} sides What both commits did.
 * @returns {Sides} The same without these.
 */
export function toRecord({ base, head, ...rest }) {
	const shorten = ({ calls, ...own }) =>
		calls ? { ...own, calls: calls.map(({ whole: _whole, ...call }) => call) } : own;
	const strip = ({ outcome: { png: _png, ...outcome }, ...side }) => ({
		...shorten(side),
		outcome: shorten(outcome),
	});

	return { ...rest, base: strip(base), head: strip(head) };
}

/** Runs a command, and undoes what it did to the files. */
async function playCommand({ run, tidy }, item, side) {
	const command = commandOn(item.command, side);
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
				limits: limitsOf(run),
				timeoutMs: COMMAND_LIMIT_MS,
				onOutput: (text) => (printed += text),
			}),
		side,
	);

	requireNoLimit(`\`${command}\``, { status, printed }, run);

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
	const isQuiet = () => {
		const calls = standIns.served;
		const last = calls.toSorted((one, other) => one.end - other.end).at(-1);
		const quietMs = last && isFailed(last) ? QUIET_AFTER_FAILURE_MS : QUIET_MS;

		return (
			!calls.some(({ end }) => Number.isNaN(end)) &&
			performance.now() - Math.max(started, last?.end ?? 0) >= quietMs
		);
	};

	while (!isQuiet() && performance.now() - started < QUIET_LIMIT_MS) {
		await sleep(LOOK_MS);
	}
}

/**
 * Does something with a server that has just started, and undoes what it did to the files, so that nothing of an earlier
 * run is left in its memory or on the disk.
 */
const withServer = ({ live, tidy }, run, side, work) =>
	tidy(async () => {
		const site = await live.serve(run, side);

		try {
			return await work(site.url);
		} finally {
			await site.stop();
		}
	}, side);

/** Sends the requests to the project's server. */
async function playRequests(context, { requests }, side) {
	const { run, standIns, begin } = context;

	return withServer(context, run, side, async (url) => {
		begin();

		const answers = [];

		for (const request of requests) {
			answers.push(await send(url, request));
		}

		await untilQuiet(standIns);

		return {
			statuses: answers.map(({ status }) => status),
			text: answers
				.map(({ status, text }, index) => `${requests[index].call}: ${status || 'no status'}\n${text}`)
				.join('\n\n'),
			env: run.app.env,
		};
	});
}

/** Uses a page, on a server of its own when the server calls a stand-in. */
async function playPage(context, item, side, selectors) {
	const { live, run, standIns } = context;
	const start = run.scene?.start;

	// A server that calls no stand-in is the same one for every artifact.
	return Object.keys(standIns.env).length > 0
		? withServer(context, start ? startedWith(run, start) : run, side, async (url) => {
				const outcome = await usePage(context, item, side, selectors, url);

				await untilQuiet(standIns);

				return outcome;
			})
		: usePage(context, item, side, selectors, await inScene(live).urlOf(side));
}

/** Uses a page in a new browser window. */
async function usePage({ live, run, standIns, begin }, { page: asked }, side, selectors, url) {
	const { scene, screen } = run;

	begin();

	const { page, png, steps, log, status, personal, close } = await captureState(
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
			personal,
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
 * @param {Set<import('./stand-in.mjs').Answer>} [taken] Where to note each answer that a call got.
 * @param {string[]} [sides] The commits to play it on.
 * @returns {Promise<{ base: Outcome[], head: Outcome[] }>} What came out of each counted run.
 * @throws {CliError} When it cannot be played, when what comes out can be about a real person, or when a service gets a call
 *     that nothing says how to answer.
 */
export async function runCase(live, item, services = [], selectors = [], taken = new Set(), sides = SIDES) {
	const standIns = new StandIns(services, taken);
	const isServed = item.page ? pagesOf(live) : servesPage(live.run);

	if (!item.command && !isServed) {
		throw new CliError('the project starts no server; give a `command`, or `app.start`');
	}

	await standIns.start();

	const { app, dir } = live.run;
	const run = { ...live.run, app: { ...app, env: { ...app.env, ...standIns.env } } };
	const context = { live, run, standIns, begin: () => standIns.begin(item.answers) };
	const [play] = [item.command && playCommand, item.requests && playRequests, playPage].filter(Boolean);

	try {
		return await withFiles(live.run, sides, [], (removeLater, reset) =>
			alternate(
				RUNS,
				live.mayContinue,
				async (side) => {
					const tidy = async (act) => {
						const result = await removeLater(act, side);

						reset(side);

						return result;
					};

					context.begin();

					const {
						text,
						folders = {},
						env,
						personal = [],
						...outcome
					} = await play({ ...context, tidy }, item, side, selectors);
					const calls = readCalls(standIns.calls);
					const shown = withoutPort(standIns.nameAddresses(text));
					const clean = cleanOutput(shown, { ...folders, [dir]: '~' }, env)
						.text.trim()
						.slice(0, MAX_TEXT);

					// The messages of the checks after this one repeat what was printed and called.
					await requireSynthetic(
						live.commits,
						[...personal, ...personalIn([clean, calls, outcome.failed])],
						item.page ? `the page at \`${item.page.path}\`` : `what came out of "${item.title}"`,
					);

					standIns.requireNoFailure();
					refuseUnknown(calls);

					return { ...outcome, calls, text: clean };
				},
				sides,
			),
		);
	} finally {
		await standIns.stop();
	}
}
