// Watches how a page behaves while it is used: its frames, its answers to actions, and how far its parts move.
import { CliError } from '../core/cli-error.mjs';

/** The name under which a page keeps what was seen. */
const LOG = '__watchedUse';

/** The least time that frames are counted over. A shorter one says nothing about a rate. */
const LEAST_PLAY_MS = 1000;

/** One in this many frames is slower than the figure for the slowest. */
const SLOWEST_OF = 100;

/** How often the memory of a page is read while it is used. */
const MEMORY_EVERY_MS = 200;

/** The most points that are kept of a run. */
const MOST_POINTS = 200;

/** Notes frames, answers and moves. Runs inside the page, before its scripts. */
function record({ log, frames }) {
	const seen = { frames: [], answers: [], shifts: [] };

	globalThis[log] = seen;

	if (frames) {
		const next = (time) => {
			seen.frames.push(time);
			requestAnimationFrame(next);
		};

		requestAnimationFrame(next);
	}

	for (const action of ['pointerdown', 'click', 'keydown', 'input']) {
		addEventListener(
			action,
			({ timeStamp }) =>
				requestAnimationFrame(() => {
					const { port1, port2 } = new MessageChannel();

					// A message is handled after the frame that was being drawn when it was sent.
					port1.onmessage = () => seen.answers.push(performance.now() - timeStamp);
					port2.postMessage(null);
				}),
			{ capture: true, passive: true },
		);
	}

	new PerformanceObserver((list) => seen.shifts.push(...list.getEntries())).observe({
		type: 'layout-shift',
		buffered: true,
	});
}

/**
 * Makes every document that a page opens from now on note what is watched.
 *
 * @param {import('playwright-core').Page} page The page, before it is opened.
 * @param {{ frames: boolean }} options Whether to count frames, which keeps the page drawing.
 */
export async function watchUse(page, { frames }) {
	await page.addInitScript(record, { log: LOG, frames });
}

/**
 * Returns the longest time from an action until the page had drawn its next frame.
 *
 * @param {import('playwright-core').Page} page The watched page.
 * @returns {Promise<number>} Milliseconds.
 * @throws {CliError} When no step was an action on the page that is open at the end.
 */
export async function longestAnswer(page) {
	const answers = await page.evaluate((log) => globalThis[log].answers, LOG);

	if (answers.length === 0) {
		throw new CliError('no step clicked, typed or pressed a key on the page that the steps end on');
	}

	return Math.max(...answers);
}

/**
 * Returns how far visible parts of a page moved without the user causing it.
 *
 * @param {import('playwright-core').Page} page The watched page.
 * @returns {Promise<number>} The sum of what the browser scores each move with, which is 0 when nothing moved.
 */
export function layoutShift(page) {
	return page.evaluate(
		(log) =>
			globalThis[log].shifts
				.filter(({ hadRecentInput }) => !hadRecentInput)
				.reduce((sum, { value }) => sum + value, 0),
		LOG,
	);
}

/**
 * Describes a list of frames.
 *
 * @param {number[]} times When each frame began, in milliseconds.
 * @returns {{ rate: number, slowest: number, count: number }} Frames per second, the time that the slowest frames
 *     took or more, and how many there were.
 * @throws {CliError} When they cover too short a time.
 */
export function describeFrames(times) {
	const lasted = times.length > 1 ? times.at(-1) - times[0] : 0;

	if (lasted < LEAST_PLAY_MS) {
		throw new CliError(
			`the steps last ${Math.round(lasted)} ms, which is too short to count frames; add \`wait\` steps while the changed part runs`,
		);
	}

	const each = times
		.slice(1)
		.map((time, index) => time - times[index])
		.sort((a, b) => b - a);

	return {
		rate: (each.length * 1000) / lasted,
		slowest: each[Math.floor(each.length / SLOWEST_OF)],
		count: each.length,
	};
}

/**
 * Shortens the course of a run, keeping the largest value of each stretch so that no stutter is lost.
 *
 * @param {[number, number][]} points Times in milliseconds with their values.
 * @returns {[number, number][]} At most 200 of them, rounded for a page.
 */
export function shortenTrace(points) {
	const each = Math.ceil(points.length / MOST_POINTS);
	const stretches = Array.from({ length: Math.ceil(points.length / each) || 0 }, (_, index) =>
		points.slice(index * each, (index + 1) * each),
	);

	return stretches.map((stretch) =>
		stretch
			.reduce((largest, point) => (point[1] > largest[1] ? point : largest))
			.map((value) => Math.round(value * 10) / 10),
	);
}

/**
 * Counts the frames of a watched page while something happens on it.
 *
 * @param {import('playwright-core').Page} page The watched page.
 * @param {(name: string) => Promise<number>} read Reads a figure of the browser's `Performance` domain.
 * @param {() => Promise<void>} play Uses the page.
 * @returns {Promise<{ frameRate: number, slowestFrames: number, frameWork: number, playMemory: number, traces: Record<string, [number, number][]> }>}
 *     The figures, and the course of the frames and the memory by the figure that they belong to.
 * @throws {CliError} When it is over too soon, or ends on another page.
 */
export async function playFrames(page, read, play) {
	const startedAt = Date.now();
	const memory = [[0, await read('JSHeapUsedSize')]];
	const before = await read('TaskDuration');
	const start = await page.evaluate(() => performance.now());
	const address = await page.evaluate(() => performance.timeOrigin);
	let isPlaying = true;
	const watching = (async () => {
		while (isPlaying) {
			await new Promise((done) => setTimeout(done, MEMORY_EVERY_MS));
			memory.push([Date.now() - startedAt, await read('JSHeapUsedSize')]);
		}
	})();

	try {
		await play();
	} finally {
		isPlaying = false;
		await watching;
	}

	const work = ((await read('TaskDuration')) - before) * 1000;
	const { frames, origin } = await page.evaluate(
		(log) => ({ frames: globalThis[log].frames, origin: performance.timeOrigin }),
		LOG,
	);

	if (origin !== address) {
		throw new CliError(
			'the steps open another page, and frames are counted on one; start `path` on the page that is played',
		);
	}

	const times = frames.filter((time) => time >= start);
	const { rate, slowest, count } = describeFrames(times);

	return {
		frameRate: rate,
		slowestFrames: slowest,
		frameWork: work / count,
		playMemory: Math.max(...memory.map(([, bytes]) => bytes)),
		traces: {
			slowestFrames: shortenTrace(times.slice(1).map((time, index) => [time - start, time - times[index]])),
			playMemory: shortenTrace(memory),
		},
	};
}
