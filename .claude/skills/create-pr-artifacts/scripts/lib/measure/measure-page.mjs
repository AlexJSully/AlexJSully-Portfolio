// Measures what a page costs in the browser: speed, work, network calls, and memory.
import { openPage } from '../browser/browser.mjs';
import { VIEWPORTS, failedStep, followSteps, settle, visit } from '../browser/capture.mjs';
import { CliError } from '../core/cli-error.mjs';
import { alternate, toSeries } from './series.mjs';

/** Counted loads of a page on each commit. */
const RUNS = { fewest: 5, most: 5 };

/** The longest to wait for the browser to report a paint, since an empty page has none. */
const PAINT_LIMIT_MS = 1000;

/** Requests that a script makes to get or send data. */
const DATA_TYPES = ['fetch', 'xhr', 'eventsource'];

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

/** Counts what a page asks for and receives from now on, over HTTP. */
function watchNetwork(page) {
	const calls = [];

	// A request to an outside host is counted when it is made, because the browser lets none of them through.
	page.on('request', (request) => {
		if (/^http/.test(request.url())) {
			calls.push(request);
		}
	});

	return {
		get count() {
			return calls.length;
		},
		/** Adds up the requests from one position to another. */
		async between(from, to) {
			const made = calls.slice(from, to);
			const received = await Promise.all(made.map(receivedBytes));

			return {
				calls: made.length,
				dataCalls: made.filter((request) => DATA_TYPES.includes(request.resourceType())).length,
				bytes: received.reduce((sum, bytes) => sum + bytes, 0),
			};
		},
	};
}

/** Returns the size of a finished answer's body as it was sent, or 0 for a request that got none. */
async function receivedBytes(request) {
	return request.timing().responseEnd === -1 || request.failure()
		? 0
		: Math.max(0, (await request.sizes()).responseBodySize);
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

		const network = watchNetwork(page);

		await visit(page, `${origin}${path}`);

		const paint = await largestPaint(page);
		const loading = (await read('TaskDuration')) * 1000;
		const loaded = network.count;
		const failed = failedStep(await followSteps(page, steps));

		if (failed) {
			throw new CliError(`\`${failed.title}\` failed: ${failed.actual}`);
		}

		if (steps.length > 0) {
			await settle(page);
		}

		const stepping = (await read('TaskDuration')) * 1000 - loading;

		const whileLoading = await network.between(0, loaded);
		const whileStepping = await network.between(loaded, network.count);

		await devtools.send('HeapProfiler.collectGarbage');

		return {
			paint,
			loading,
			stepping,
			loadingCalls: whileLoading.calls,
			loadingData: whileLoading.dataCalls,
			steppingCalls: whileStepping.calls,
			steppingData: whileStepping.dataCalls,
			steppingBytes: whileStepping.bytes,
			memory: await read('JSHeapUsedSize'),
		};
	} finally {
		await close();
	}
}

/** What every request figure counts. */
const ALL_CALLS = 'Requests the page made over the network, to outside hosts too, which get no answer here.';
const DATA_CALLS = 'The requests that scripts made to get or send data.';

/** The figures of a page. One marked `ifAny` is left out when it is 0 in every run of both commits. */
const FIGURES = [
	{
		key: 'paint',
		name: 'Largest contentful paint',
		unit: 'ms',
		about: 'When the largest text or image appeared.',
	},
	{
		key: 'loading',
		name: 'Main-thread work, loading',
		unit: 'ms',
		about: "How long loading kept the browser's main thread busy.",
	},
	{
		key: 'stepping',
		name: 'Main-thread work, using the page',
		unit: 'ms',
		about: "How long the steps kept the browser's main thread busy.",
		stepsOnly: true,
	},
	{ key: 'loadingCalls', name: 'Network calls, loading', unit: 'count', about: ALL_CALLS },
	{ key: 'loadingData', name: 'Data calls, loading', unit: 'count', about: DATA_CALLS, ifAny: true },
	{ key: 'steppingCalls', name: 'Network calls, using the page', unit: 'count', about: ALL_CALLS, ifAny: true },
	{ key: 'steppingData', name: 'Data calls, using the page', unit: 'count', about: DATA_CALLS, ifAny: true },
	{
		key: 'steppingBytes',
		name: 'Received, using the page',
		unit: 'bytes',
		about: 'Size of the answers to those requests, as they were sent.',
		ifAny: true,
	},
	{
		key: 'memory',
		name: 'JavaScript memory',
		unit: 'bytes',
		about: 'What scripts still hold at the end, once unused memory is freed.',
	},
];

/**
 * Measures how fast a page loads, how busy it keeps the browser, what it asks the network for, and how much memory
 * its scripts hold.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {Record<string, string>} origins Address of the `base` and `head` sites.
 * @param {{ path: string, steps: import('../browser/capture.mjs').Step[] }} target The page, and what to do on it.
 * @returns {Promise<import('./series.mjs').Series[]>} One series per figure.
 * @throws {import('../core/cli-error.mjs').CliError} When a step fails.
 */
export async function measurePage(browser, origins, target) {
	const samples = await alternate(
		RUNS,
		() => true,
		(side) => samplePage(browser, origins[side], target),
	);
	const all = [...samples.base, ...samples.head];
	const shown = FIGURES.filter(
		({ key, stepsOnly, ifAny }) =>
			!(stepsOnly && target.steps.length === 0) && !(ifAny && all.every((sample) => sample[key] === 0)),
	);

	return toSeries(
		samples,
		shown.map(({ key, name, unit, about }) => ({ key, group: `The page \`${target.path}\``, name, unit, about })),
	);
}
