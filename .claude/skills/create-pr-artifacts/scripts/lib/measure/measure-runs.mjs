// Measures speed and memory by repeating the same work on both commits: a page, a command, or a request.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openPage } from '../browser/browser.mjs';
import { VIEWPORTS, followSteps, settle, visit } from '../browser/capture.mjs';
import { CliError } from '../core/cli-error.mjs';
import { run } from '../core/processes.mjs';

/** Counted runs of a command or a request on each commit: the fewest, and the most when the budget allows. */
const RUNS = { fewest: 3, most: 7 };

/** Counted loads of a page on each commit. */
const PAGE_RUNS = { fewest: 5, most: 5 };

const COMMAND_LIMIT_MS = 60_000;

/** One run of a request asks this many times in a row, or for this long when it is slow. */
export const REQUESTS_PER_RUN = 10;
const REQUEST_RUN_MS = 2000;
const REQUEST_LIMIT_MS = 10_000;

/** The longest to wait for the browser to report a paint, since an empty page has none. */
const PAINT_LIMIT_MS = 1000;

/** The program that reports a command's peak memory, how to ask it on each system, and how to read its answer. */
const TIME_PROGRAM = '/usr/bin/time';
const PEAK_MEMORY = {
	darwin: { args: ['-l', '-o'], read: (text) => Number(/(\d+)\s+maximum resident set size/.exec(text)?.[1]) },
	linux: { args: ['-f', '%M', '-o'], read: (text) => Number(text.trim().split('\n').at(-1) || NaN) * 1024 },
};

/**
 * One figure, measured repeatedly on both commits.
 *
 * @typedef {object} Series
 * @property {string} group What was measured, with code in backticks.
 * @property {string} name The figure, such as `Time`.
 * @property {string} about What the figure is.
 * @property {'ms' | 'bytes'} unit Unit of every value.
 * @property {number[]} base One value per counted run of the base commit.
 * @property {number[]} head One value per counted run of the head commit.
 * @property {boolean} [around] Whether it covers a whole command that also reports figures of its own.
 */

/** A line with which a command reports a figure of its own, such as `measure One call: 1.8 ms`. */
const OWN_FIGURE = /^measure (\S.{0,59}): (\d+(?:\.\d+)?) (ms|bytes)\s*$/gm;

/** Returns the middle value of a list of numbers. */
export function median(values) {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);

	return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Names the commit in a problem that `measure` reports.
 *
 * @template T
 * @param {string} side `base` or `head`.
 * @param {() => Promise<T>} measure The work.
 * @returns {Promise<T>} What it returns.
 */
export async function onCommit(side, measure) {
	try {
		return await measure();
	} catch (error) {
		throw error instanceof CliError ? new CliError(`${error.message} on the ${side} commit`) : error;
	}
}

/** Runs `sample` on each commit in turn, so that a busy moment affects both. */
async function alternate({ fewest, most }, mayContinue, sample) {
	const samples = { base: [], head: [] };

	// The first run of each fills caches and is not counted.
	for (let round = 0; round <= most && (round <= fewest || mayContinue()); round += 1) {
		for (const side of round % 2 === 0 ? ['base', 'head'] : ['head', 'base']) {
			const result = await onCommit(side, () => sample(side));

			if (round > 0) {
				samples[side].push(result);
			}
		}
	}

	return samples;
}

/** Turns samples into one series per figure, leaving out a figure that some run did not report. */
function toSeries(samples, figures) {
	return figures
		.map(({ key, ...figure }) => ({
			...figure,
			base: samples.base.map((sample) => sample[key]),
			head: samples.head.map((sample) => sample[key]),
		}))
		.filter(({ base, head }) => [...base, ...head].every(Number.isFinite));
}

/** Returns the figures that a command printed, by name. */
function readOwnFigures(stdout) {
	return Object.fromEntries(
		[...stdout.matchAll(OWN_FIGURE)].map(([, name, value, unit]) => [name, { value: Number(value), unit }]),
	);
}

/** Turns the figures that a command printed into one series each. Throws when a run did not print one of them. */
function ownSeries(samples, group, shown) {
	const all = [...samples.base, ...samples.head];
	const names = [...new Set(all.flatMap(({ own }) => Object.keys(own)))];

	return names.map((name) => {
		const { unit } = all.find(({ own }) => own[name]).own[name];

		if (all.some(({ own }) => own[name]?.unit !== unit)) {
			throw new CliError(`${shown} did not print \`measure ${name}\` in ${unit} on every run`);
		}

		return {
			group,
			name: `${name[0].toUpperCase()}${name.slice(1)}`,
			about: 'Measured inside the command, which printed it.',
			unit,
			base: samples.base.map(({ own }) => own[name].value),
			head: samples.head.map(({ own }) => own[name].value),
		};
	});
}

/** Runs a command line and returns its result with its peak memory, which is `NaN` where the system reports none. */
async function runMeasured(command, options, folder) {
	const reader = PEAK_MEMORY[process.platform];

	if (!reader) {
		return { ...(await run(command, [], { ...options, shell: true })), memory: NaN };
	}

	const report = join(folder, 'memory.txt');
	const result = await run(TIME_PROGRAM, [...reader.args, report, '/bin/sh', '-c', command], options);

	return result.missing
		? { ...(await run(command, [], { ...options, shell: true })), memory: NaN }
		: { ...result, memory: result.status === 0 ? reader.read(readFileSync(report, 'utf8')) : NaN };
}

/**
 * Measures how long a command takes, the most memory it uses, and any figure it prints as
 * `measure <name>: <number> ms` or `bytes`.
 *
 * @param {{ name: string, command: string }} timing The command and its label.
 * @param {Record<string, { cwd: string, env: NodeJS.ProcessEnv }>} sides Where and how it runs on `base` and `head`.
 * @param {() => boolean} mayContinue Whether there is time for runs beyond the fewest.
 * @returns {Promise<{ series: Series[], output: { base: string, head: string } }>} Its own figures first,
 *     then its time, its peak memory where the system reports it, and what the first counted run printed on each commit.
 * @throws {CliError} When the command fails, runs for too long, or leaves out one of its figures in some run.
 */
export async function measureCommand({ name, command }, sides, mayContinue) {
	const folder = mkdtempSync(join(tmpdir(), 'create-pr-artifacts-memory-'));
	const shown = `\`${command.replaceAll('`', "'")}\``;

	try {
		const samples = await alternate(RUNS, mayContinue, async (side) => {
			const result = await runMeasured(command, { ...sides[side], timeoutMs: COMMAND_LIMIT_MS }, folder);

			if (result.status !== 0) {
				const cause = result.timedOut ? 'ran for over a minute' : `exited with code ${result.status}`;

				throw new CliError(`${shown} ${cause}`);
			}

			return { ...result, own: readOwnFigures(result.stdout) };
		});
		const own = ownSeries(samples, name, shown);
		const whole = toSeries(samples, [
			{
				key: 'ms',
				group: name,
				name: 'Time',
				unit: 'ms',
				about: 'Clock time of the whole command, from its start to its exit.',
			},
			{
				key: 'memory',
				group: name,
				name: 'Peak memory',
				unit: 'bytes',
				about: "The most memory that the command's largest process held at once.",
			},
		]);

		const series = [...own, ...whole.map((item) => ({ ...item, around: own.length > 0 }))];

		return { series, output: { base: samples.base[0].stdout, head: samples.head[0].stdout } };
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** Asks for an address repeatedly and returns the middle response time. */
async function sampleRequest(url, shown) {
	const times = [];
	const started = performance.now();

	while (times.length === 0 || (times.length < REQUESTS_PER_RUN && performance.now() - started < REQUEST_RUN_MS)) {
		const asked = performance.now();
		let response;

		try {
			response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(REQUEST_LIMIT_MS) });
			await response.arrayBuffer();
		} catch (error) {
			throw new CliError(`${shown} got no answer: ${error.message}`);
		}

		if (response.status >= 400) {
			throw new CliError(`${shown} answered with status ${response.status}`);
		}

		times.push(performance.now() - asked);
	}

	return { ms: median(times) };
}

/**
 * Measures how long the server takes to answer a GET request.
 *
 * @param {{ name: string, request: string }} timing The path to ask for and its label.
 * @param {Record<string, string>} origins Address of the `base` and `head` servers.
 * @param {() => boolean} mayContinue Whether there is time for runs beyond the fewest.
 * @returns {Promise<Series[]>} Its response time.
 * @throws {CliError} When the server does not answer, or answers with an error.
 */
export async function measureRequest({ name, request }, origins, mayContinue) {
	const samples = await alternate(RUNS, mayContinue, (side) =>
		sampleRequest(`${origins[side]}${request}`, `\`GET ${request}\``),
	);

	return toSeries(samples, [
		{
			key: 'ms',
			group: name,
			name: 'Response time',
			unit: 'ms',
			about: 'From asking until the whole answer arrived.',
		},
	]);
}

/** Returns when the largest text or image was painted, or `NaN` for a page that painted none. */
async function largestPaint(page) {
	const ms = await page.evaluate(
		(limit) =>
			new Promise((done) => {
				setTimeout(done, limit, null);
				new PerformanceObserver((list) => done(list.getEntries().at(-1).startTime)).observe({
					type: 'largest-contentful-paint',
					buffered: true,
				});
			}),
		PAINT_LIMIT_MS,
	);

	return ms ?? NaN;
}

/** Loads a page once, follows the steps, and returns what the browser reports. */
async function samplePage(browser, origin, { path, steps }) {
	const { page, close } = await openPage(browser, { viewport: VIEWPORTS.desktop });

	try {
		const devtools = await page.context().newCDPSession(page);
		const read = async (name) => {
			const { metrics } = await devtools.send('Performance.getMetrics');

			return metrics.find((metric) => metric.name === name)?.value ?? NaN;
		};

		await devtools.send('Performance.enable');
		await visit(page, `${origin}${path}`);

		const paint = await largestPaint(page);
		const loading = (await read('TaskDuration')) * 1000;
		const failed = (await followSteps(page, steps)).find(({ status }) => status === 'failed');

		if (failed) {
			throw new CliError(`\`${failed.title}\` failed: ${failed.actual}`);
		}

		if (steps.length > 0) {
			await settle(page);
		}

		const stepping = (await read('TaskDuration')) * 1000 - loading;

		await devtools.send('HeapProfiler.collectGarbage');

		return { paint, loading, stepping, memory: await read('JSHeapUsedSize') };
	} finally {
		await close();
	}
}

/**
 * Measures how fast a page loads, how busy it keeps the browser, and how much memory its scripts hold.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {Record<string, string>} origins Address of the `base` and `head` sites.
 * @param {{ path: string, steps: import('../browser/capture.mjs').Step[] }} target The page, and what to do on it.
 * @returns {Promise<Series[]>} One series per figure.
 * @throws {CliError} When a step fails.
 */
export async function measurePage(browser, origins, target) {
	const samples = await alternate(
		PAGE_RUNS,
		() => true,
		(side) => samplePage(browser, origins[side], target),
	);
	const group = `The page \`${target.path}\``;
	const hasSteps = target.steps.length > 0;

	return toSeries(samples, [
		{
			key: 'paint',
			group,
			name: 'Largest contentful paint',
			unit: 'ms',
			about: 'When the largest text or image appeared.',
		},
		{
			key: 'loading',
			group,
			name: 'Main-thread work, loading',
			unit: 'ms',
			about: "How long loading kept the browser's main thread busy.",
		},
		...(hasSteps
			? [
					{
						key: 'stepping',
						group,
						name: 'Main-thread work, using the page',
						unit: 'ms',
						about: "How long the steps kept the browser's main thread busy.",
					},
				]
			: []),
		{
			key: 'memory',
			group,
			name: 'JavaScript memory',
			unit: 'bytes',
			about: `What scripts still hold after ${hasSteps ? 'the steps' : 'loading'}, once unused memory is freed.`,
		},
	]);
}
