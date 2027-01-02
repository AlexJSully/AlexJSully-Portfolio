// Measures what a page costs in the browser: speed, work, network calls, memory, and how smoothly it runs.
import { isClear } from '../../render/performance/figures.mjs';
import { openPage } from '../browser/browser.mjs';
import { failedStep, followSteps, openingOf, putInPlace, settle, visit } from '../browser/capture.mjs';
import { requireSameScene } from '../browser/same-start.mjs';
import { storeFirst } from '../browser/scene-setup.mjs';
import { CliError } from '../core/cli-error.mjs';
import { redact } from '../core/text/guard.mjs';
import { SIDES } from '../project/workspace.mjs';
import { stableName } from './measure-sizes.mjs';
import { alternate, median, toSeries } from './series.mjs';
import { layoutShift, longestAnswer, playFrames, watchUse } from './watch-use.mjs';

/** Counted loads of a page on each commit. */
const RUNS = { fewest: 5, most: 5 };

/** The longest to wait for the browser to report a paint, since an empty page has none. */
const PAINT_LIMIT_MS = 1000;

/** Requests that a script makes to get or send data. */
export const DATA_TYPES = ['fetch', 'xhr', 'eventsource'];

/** What a figure is left out for when the steps leave the page. */
const LEFT_PAGE =
	"How long the steps kept the browser busy was not measured, because a step opens another page, where the browser's count starts again.";

/**
 * A kind of request that every run of one commit makes more often than any run of the other.
 *
 * @typedef {object} OtherRequest
 * @property {'loading' | 'using'} phase When the page makes it.
 * @property {string} type What it is for, as the browser names it, such as `script` or `fetch`.
 * @property {string} name Its path without a query, after its host when that is not this computer. The name of a file has no
 *     hash of the build in it.
 * @property {number} base How often a run of the base commit makes it.
 * @property {number} head How often a run of the head commit makes it.
 */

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

/**
 * Names a request so that the same one matches in every run, and without the query, which can hold a value. The path of a
 * request for data stays as it is, because what looks like a hash there can be the number of a record.
 */
function nameRequest(request) {
	const { hostname, pathname } = new URL(request.url());
	const host = hostname === 'localhost' || hostname === '127.0.0.1' ? '' : hostname;

	const type = request.resourceType();
	const path = DATA_TYPES.includes(type) ? pathname : stableName(pathname);

	return `${type} ${redact(`${host}${path}`).text}`;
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
				names: made.map(nameRequest),
				leavesPage: made.some(
					(request) => request.isNavigationRequest() && request.frame() === page.mainFrame(),
				),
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

/** Follows the steps, and stops at the first that fails. */
async function follow(page, steps) {
	const failed = failedStep(await followSteps(page, steps));

	if (failed) {
		throw new CliError(`\`${failed.title}\` failed: ${failed.actual}`);
	}
}

/** Loads a page once, follows the steps, and returns what the browser reports. */
async function samplePage(browser, origin, { path, steps, size = 'desktop', setup = {} }, wanted) {
	const { store, ...scene } = setup;
	const wants = (group) => wanted.includes(group);
	const { page, close } = await openPage(browser, { ...openingOf(size), motion: wants('frames') });

	try {
		const devtools = await page.context().newCDPSession(page);
		const read = async (name) => {
			const { metrics } = await devtools.send('Performance.getMetrics');

			return metrics.find((metric) => metric.name === name)?.value ?? NaN;
		};

		await devtools.send('Performance.enable');

		if (['frames', 'response', 'shift'].some(wants)) {
			await watchUse(page, { frames: wants('frames') });
		}

		const network = watchNetwork(page);

		await visit(page, `${origin}${path}`, { store });

		const paint = await largestPaint(page);
		const loading = (await read('TaskDuration')) * 1000;
		const loaded = network.count;

		await putInPlace(page, scene);

		// What puts the scene in place is no part of loading the page or of using it.
		const placed = { work: (await read('TaskDuration')) * 1000, calls: network.count };
		const use = () => follow(page, steps);
		const played = wants('frames') ? await playFrames(page, read, use) : await use();

		if (steps.length > 0) {
			await settle(page);
		}

		const work = (await read('TaskDuration')) * 1000 - placed.work;
		const whileLoading = await network.between(0, loaded);
		const whileStepping = await network.between(placed.calls, network.count);

		await devtools.send('HeapProfiler.collectGarbage');

		return {
			...played,
			...(wants('response') && { response: await longestAnswer(page) }),
			...(wants('shift') && { shift: await layoutShift(page) }),
			paint,
			loading,
			stepping: whileStepping.leavesPage ? NaN : work,
			loadingCalls: whileLoading.calls,
			loadingData: whileLoading.dataCalls,
			steppingCalls: whileStepping.calls,
			steppingData: whileStepping.dataCalls,
			steppingBytes: whileStepping.bytes,
			memory: await read('JSHeapUsedSize'),
			leavesPage: whileStepping.leavesPage,
			requests: { loading: whileLoading.names, using: whileStepping.names },
		};
	} finally {
		await close();
	}
}

/** Lists the requests that every run of one commit makes more often than any run of the other. */
function otherRequests(samples) {
	return ['loading', 'using'].flatMap((phase) => {
		const namesOf = ({ requests }) => requests[phase];
		const names = new Set([...samples.base, ...samples.head].flatMap(namesOf));

		return [...names]
			.sort()
			.map((named) => {
				const [type, name] = named.split(' ', 2);
				const countIn = (sample) => namesOf(sample).filter((each) => each === named).length;

				return { phase, type, name, base: samples.base.map(countIn), head: samples.head.map(countIn) };
			})
			.filter(isClear)
			.map(({ base, head, ...request }) => ({ ...request, base: median(base), head: median(head) }));
	});
}

/** What every request figure counts. */
const ALL_CALLS = 'Requests the page made over the network, to outside hosts too, which get no answer here.';
const DATA_CALLS = 'The requests that scripts made to get or send data.';

/** The figures of a page, by the group that asks for them. One marked `ifAny` is left out when it is 0 in every run of both commits. */
const FIGURES = [
	{
		key: 'frameRate',
		group: 'frames',
		name: 'Frame rate',
		unit: 'fps',
		better: 'more',
		about: 'Frames per second while the steps ran. This browser stops at 60 and draws graphics in software, so the rate compares two commits and does not say what the computer of a player reaches.',
	},
	{
		key: 'slowestFrames',
		group: 'frames',
		name: 'Slowest frames',
		unit: 'ms',
		about: 'One frame in 100 took this long or longer. At 60 frames a second, one takes 16.7 ms.',
	},
	{
		key: 'frameWork',
		group: 'frames',
		name: 'Work per frame',
		unit: 'ms',
		about: "How long one frame kept the browser's main thread busy, on average. It differs even where both commits reach 60 frames a second.",
	},
	{
		key: 'playMemory',
		group: 'frames',
		name: 'Most memory while playing',
		unit: 'bytes',
		about: 'The most that scripts held at one moment while the steps ran, with what they no longer use.',
	},
	{
		key: 'response',
		group: 'response',
		name: 'Slowest response to an action',
		unit: 'ms',
		about: 'The longest time from a click, a key or typed text until the page had drawn its next frame.',
	},
	{
		key: 'shift',
		group: 'shift',
		name: 'Layout shift',
		unit: 'score',
		about: 'How much of the page moved, and how far, without the user causing it, as browsers score it. 0 is none.',
	},
	{
		key: 'paint',
		group: 'paint',
		name: 'Largest contentful paint',
		unit: 'ms',
		about: 'When the largest text or image appeared.',
	},
	{
		key: 'loading',
		group: 'work',
		name: 'Main-thread work, loading',
		unit: 'ms',
		about: "How long loading kept the browser's main thread busy.",
	},
	{
		key: 'stepping',
		group: 'work',
		name: 'Main-thread work, using the page',
		unit: 'ms',
		about: "How long the steps kept the browser's main thread busy.",
		stepsOnly: true,
	},
	{ key: 'loadingCalls', group: 'network', name: 'Network calls, loading', unit: 'count', about: ALL_CALLS },
	{
		key: 'loadingData',
		group: 'network',
		name: 'Data calls, loading',
		unit: 'count',
		about: DATA_CALLS,
		ifAny: true,
	},
	{
		key: 'steppingCalls',
		group: 'network',
		name: 'Network calls, using the page',
		unit: 'count',
		about: ALL_CALLS,
		ifAny: true,
	},
	{
		key: 'steppingData',
		group: 'network',
		name: 'Data calls, using the page',
		unit: 'count',
		about: DATA_CALLS,
		ifAny: true,
	},
	{
		key: 'steppingBytes',
		group: 'network',
		name: 'Received, using the page',
		unit: 'bytes',
		about: 'Size of the answers to those requests, as they were sent.',
		ifAny: true,
	},
	{
		key: 'memory',
		group: 'memory',
		name: 'JavaScript memory',
		unit: 'bytes',
		about: 'What scripts still hold at the end, once unused memory is freed.',
	},
];

/** Names of the groups of figures. */
export const PAGE_FIGURES = [...new Set(FIGURES.map(({ group }) => group))];

/** The groups that a page is measured by unless it is asked for others, which are the last four. */
export const USUAL_FIGURES = PAGE_FIGURES.slice(-4);

/** The groups that need steps, because they are measured while the page is used. */
export const USE_FIGURES = ['frames', 'response'];

/**
 * Measures how fast a page loads, how busy it keeps the browser, what it asks the network for, and how much memory
 * its scripts hold, or other figures that are asked for.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {Record<string, string>} origins Address of the `base` and `head` sites.
 * @param {{ path: string, steps: import('../browser/capture.mjs').Step[], size?: 'desktop' | 'mobile', figures?: string[], setups?: Record<'base' | 'head', import('../browser/scene-setup.mjs').Setup> }} target
 *     The page, what to do on it, its size, the groups of {@link PAGE_FIGURES} to measure, and what each commit's page
 *     starts from.
 * @returns {Promise<{ series: import('./series.mjs').Series[], requests: OtherRequest[], notes: string[] }>} One series per
 *     figure, the requests that only one commit makes or makes more often, and what was left out.
 * @throws {import('../core/cli-error.mjs').CliError} When a step fails, or does something else on base than on head.
 */
export async function measurePage(browser, origins, target) {
	const wanted = target.figures ?? USUAL_FIGURES;
	const { path, setups } = target;
	const starts = Object.fromEntries(SIDES.map((side) => [side, storeFirst(target.steps, setups?.[side])]));

	await requireSameScene(
		browser,
		{ base: `${origins.base}${path}`, head: `${origins.head}${path}` },
		target,
		openingOf(target.size ?? 'desktop'),
	);

	const samples = await alternate(
		RUNS,
		() => true,
		(side) => samplePage(browser, origins[side], { ...target, ...starts[side] }, wanted),
	);
	const all = [...samples.base, ...samples.head];
	const shown = FIGURES.filter(
		({ key, group, stepsOnly, ifAny }) =>
			wanted.includes(group) &&
			!(stepsOnly && starts.head.steps.length === 0) &&
			!(ifAny && all.every((sample) => sample[key] === 0)),
	);

	return {
		series: toSeries(
			samples,
			shown.map(({ key, name, unit, better, about }) => ({
				key,
				group: `The page \`${target.path}\``,
				name,
				unit,
				better,
				about,
			})),
		),
		requests: otherRequests(samples),
		notes: wanted.includes('work') && all.some(({ leavesPage }) => leavesPage) ? [LEFT_PAGE] : [],
	};
}
