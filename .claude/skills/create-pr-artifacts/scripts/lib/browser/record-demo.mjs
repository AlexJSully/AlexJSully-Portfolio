// Records one short video of the behaviour a pull request changes: head alone, or base and head side by side under
// their labels. A terminal demo replays output that was recorded from a real run.
import { readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CliError } from '../core/cli-error.mjs';
import { cleanOutput } from '../core/guard.mjs';
import { run } from '../core/processes.mjs';
import { openPage } from './browser.mjs';
import { followSteps, visit } from './capture.mjs';
import { coverEmails } from './cover-emails.mjs';

/** Limits of the published video. */
export const MAX_VIDEO_BYTES = 10_000_000;
const MAX_SECONDS = 60;

/** Size of a page that fills the video, and of one side when there are two. */
export const FULL = { width: 1280, height: 800 };
export const PANE = { width: 960, height: 640 };

const TOO_LONG = `the demo is longer than ${MAX_SECONDS} seconds; use fewer steps or a shorter command`;

const STEP_PAUSE_MS = 900;
const ENDING_MS = 1200;

/** How long the last frame of a terminal recording stays, so that its output can be read. */
const READING_MS = 5000;

/** A pause in a terminal recording longer than this is shortened, and the caption says so. */
const LONGEST_PAUSE_MS = 1000;

const COMMAND_LIMIT_MS = 120_000;

/** Bit rates tried in turn until the MP4 fits. */
const QUALITIES = [23, 28, 34];

const ACTION_STYLE = {
	cursor: 'pointer',
	duration: 600,
	style: { title: 'display: none', highlight: 'outline: 3px solid #0969da; outline-offset: 2px' },
};

/** Escapes text for HTML. */
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Records a page while following the steps. Values that the first steps store are in place before the video starts.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} url Address to open.
 * @param {import('./capture.mjs').Step[]} steps The steps.
 * @param {string} file Where to write the WebM.
 * @param {{ width: number, height: number }} size Size of the page.
 * @returns {Promise<{ file: string, seconds: number, steps: Awaited<ReturnType<typeof followSteps>>, emails: number }>} The recording.
 * @throws {CliError} When it is longer than a demo may be.
 */
export async function recordPage(browser, url, steps, file, size) {
	const { page, close } = await openPage(browser, { viewport: size, motion: true });
	const firstShown = steps.findIndex(({ action }) => action !== 'store');
	const setUp = firstShown === -1 ? steps.length : firstShown;

	try {
		await visit(page, url);

		const prepared = await followSteps(page, steps.slice(0, setUp));
		const countEmails = await coverEmails(page);

		await page.screencast.start({ path: file, size });

		const started = performance.now();

		await page.screencast.showActions(ACTION_STYLE);
		await page.waitForTimeout(STEP_PAUSE_MS);

		const results = await followSteps(page, steps.slice(setUp), STEP_PAUSE_MS);

		await page.waitForTimeout(ENDING_MS);

		const seconds = (performance.now() - started) / 1000;

		await page.screencast.stop();

		if (seconds > MAX_SECONDS) {
			throw new CliError(TOO_LONG);
		}

		return { file, seconds, steps: [...prepared, ...results], emails: countEmails() };
	} finally {
		await close();
	}
}

/**
 * Output of a real command, piece by piece.
 *
 * @typedef {{ command: string, status: number | null, pieces: { at: number, text: string }[], redacted: string[] }} TerminalRecording
 */

/**
 * Runs a command and records what it prints and when. Private values and the run's own folder are
 * replaced before anything else sees the output.
 *
 * @param {string} command Command line.
 * @param {{ cwd: string, env: NodeJS.ProcessEnv, runDir: string }} options Where and how it runs.
 * @returns {Promise<TerminalRecording>} The recording.
 */
export async function recordCommand(command, { cwd, env, runDir }) {
	const started = performance.now();
	const raw = { stdout: [], stderr: [] };
	const result = await run(command, [], {
		cwd,
		env,
		shell: true,
		timeoutMs: COMMAND_LIMIT_MS,
		onOutput: (text, stream) => raw[stream].push({ at: performance.now() - started, text }),
	});

	if (result.timedOut) {
		throw new CliError(`\`${command}\` ran for over ${COMMAND_LIMIT_MS / 60_000} minutes`);
	}

	const streams = Object.values(raw).map((pieces) => cleanPieces(pieces, { [cwd]: '.', [runDir]: '~' }));

	return {
		command,
		status: result.status,
		pieces: streams.flatMap(({ pieces }) => pieces).sort((a, b) => a.at - b.at),
		redacted: [...new Set(streams.flatMap(({ found }) => found))],
	};
}

/** Joins pieces into whole lines, each at the time it was complete. */
function toLines(pieces) {
	const lines = [];
	let open = '';

	for (const { at, text } of pieces) {
		const end = Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r')) + 1;

		if (end > 0) {
			lines.push({ at, text: open + text.slice(0, end) });
			open = '';
		}

		open += text.slice(end);
	}

	return open ? [...lines, { at: pieces.at(-1).at, text: open }] : lines;
}

/**
 * Cleans what one stream printed. A program can print a private value in two pieces, so whole lines are cleaned, and
 * when one spans several lines the output becomes a single piece.
 */
function cleanPieces(pieces, folders) {
	const lines = toLines(pieces).map(({ at, text }) => ({ at, ...cleanOutput(text, folders) }));
	const whole = cleanOutput(pieces.map(({ text }) => text).join(''), folders);
	const isComplete = lines.map(({ text }) => text).join('') === whole.text;

	return {
		pieces: isComplete ? lines.map(({ at, text }) => ({ at, text })) : [{ at: pieces.at(-1).at, text: whole.text }],
		found: whole.found,
	};
}

/**
 * Turns recorded times into replay times, shortening long pauses.
 *
 * @param {{ at: number, text: string }[]} pieces Output with the time each piece appeared.
 * @returns {{ timeline: { at: number, text: string }[], shortened: boolean }} The same output with replay
 *     times, and whether any pause was shortened.
 */
export function replayTimes(pieces) {
	let clock = 0;
	let previous = 0;
	let shortened = false;
	const timeline = pieces.map(({ at, text }) => {
		const gap = at - previous;

		shortened ||= gap > LONGEST_PAUSE_MS;
		clock += Math.min(gap, LONGEST_PAUSE_MS);
		previous = at;

		return { at: Math.round(clock), text };
	});

	return { timeline, shortened };
}

/** Returns the page that shows two sides under their labels, or one side with nothing around it. */
function stage(title, sides) {
	const panes = sides.map(({ label, content }, index) =>
		sides.length === 1
			? content
			: `<section class="${index === 0 ? 'base' : 'head'}"><h2>${escape(label)}</h2>${content}</section>`,
	);
	const body = sides.length === 1 ? panes[0] : `<h1>${escape(title)}</h1><main>${panes.join('')}</main>`;

	return `<!doctype html><style>
		body{margin:0;background:#0d1117;color:#f0f6fc;font:16px system-ui,sans-serif}
		h1{margin:0;padding:12px 16px;font-size:20px} main{display:flex;gap:12px;padding:0 12px 12px}
		section{width:${PANE.width}px;border:2px solid;border-radius:8px;overflow:hidden}
		h2{margin:0;padding:8px 14px;font-size:18px;color:#fff}
		.base{border-color:#388bfd}.base h2{background:#1158c7}.head{border-color:#2ea043}.head h2{background:#196c2e}
		video{display:block;width:${PANE.width}px;height:${PANE.height}px;background:#fff}
		pre{margin:0;padding:14px;box-sizing:border-box;width:${PANE.width}px;height:${PANE.height}px;overflow:hidden;font:17px/1.45 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
	</style>${body}`;
}

/**
 * Records a stage page from its first frame until `play` resolves.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} html The stage.
 * @param {number} sideCount How many sides it shows.
 * @param {string} file Where to write the WebM.
 * @param {(page: import('playwright-core').Page) => Promise<unknown>} play Plays the sides.
 * @param {number} [endingMs] How long the last frame stays.
 * @returns {Promise<number>} Length in seconds.
 */
async function recordStage(browser, html, sideCount, file, play, endingMs = ENDING_MS) {
	const viewport =
		sideCount === 1
			? PANE
			: { width: (PANE.width + 4) * sideCount + 12 * (sideCount + 1), height: PANE.height + 104 };
	const { page, close } = await openPage(browser, { viewport, motion: true });

	try {
		await page.setContent(html);
		await page.screencast.start({ path: file, size: viewport });

		const started = performance.now();
		const finished = await Promise.race([
			play(page).then(() => true),
			page.waitForTimeout((MAX_SECONDS - 2) * 1000 - endingMs).then(() => false),
		]);

		if (!finished) {
			throw new CliError(TOO_LONG);
		}

		await page.waitForTimeout(endingMs);

		const seconds = (performance.now() - started) / 1000;

		await page.screencast.stop();

		return seconds;
	} finally {
		await close();
	}
}

/**
 * Joins recordings of a page side by side under their labels.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} title Title shown above them.
 * @param {{ label: string, file: string }[]} sides Both recordings, base first.
 * @param {string} file Where to write the WebM.
 * @returns {Promise<number>} Length in seconds.
 */
export function joinRecordings(browser, title, sides, file) {
	const panes = sides.map(({ label, file: source }) => ({
		label,
		content: `<video muted src="data:video/webm;base64,${readFileSync(source).toString('base64')}"></video>`,
	}));

	return recordStage(browser, stage(title, panes), sides.length, file, (page) =>
		page.evaluate(() =>
			Promise.all(
				[...document.querySelectorAll('video')].map(async (video) => {
					const ended = new Promise((done) => video.addEventListener('ended', done, { once: true }));

					await video.play();
					await ended;
				}),
			),
		),
	);
}

/**
 * Replays recorded terminal output, side by side under its labels when there are two.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} title Title shown above two sides.
 * @param {{ label: string, recording: TerminalRecording }[]} sides One or two recordings, base first.
 * @param {string} file Where to write the WebM.
 * @returns {Promise<{ seconds: number, shortened: boolean }>} Length, and whether a pause was shortened.
 */
export async function replayTerminals(browser, title, sides, file) {
	const replays = sides.map(({ recording }) => replayTimes(recording.pieces));
	const panes = sides.map(({ label, recording }) => ({
		label,
		content: `<pre>$ ${escape(recording.command)}\n</pre>`,
	}));
	const seconds = await recordStage(
		browser,
		stage(title, panes),
		sides.length,
		file,
		(page) =>
			page.evaluate(
				(timelines) =>
					Promise.all(
						timelines.map(async (timeline, index) => {
							const screen = document.querySelectorAll('pre')[index];
							const started = performance.now();

							for (const { at, text } of timeline) {
								await new Promise((done) => setTimeout(done, 700 + at - (performance.now() - started)));
								screen.append(text);
								screen.scrollTop = screen.scrollHeight;
							}
						}),
					),
				replays.map(({ timeline }) => timeline),
			),
		READING_MS,
	);

	return { seconds, shortened: replays.some(({ shortened }) => shortened) };
}

/**
 * Draws frames from the whole length of a recording on one picture, so that a person can check it at a glance.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} webm The recording.
 * @param {number} seconds Its length.
 * @returns {Promise<Buffer>} A JPEG with six numbered frames.
 */
export async function drawFrames(browser, webm, seconds) {
	const { page, close } = await openPage(browser, { viewport: { width: 1400, height: 900 }, motion: true });

	try {
		await page.setContent(
			'<style>body{margin:0;padding:12px;background:#fff}main{display:grid;grid-template-columns:1fr 1fr;gap:12px}canvas{width:100%;outline:1px solid #8b949e}figure{margin:0;font:600 14px system-ui,sans-serif}</style><main></main>',
		);
		await page.evaluate(
			async ({ source, times }) => {
				const video = document.createElement('video');
				const happens = (name) => new Promise((done) => video.addEventListener(name, done, { once: true }));
				const loaded = happens('loadeddata');

				video.muted = true;
				video.src = source;
				await loaded;

				for (const time of times) {
					const moved = happens('seeked');

					video.currentTime = time;
					await moved;

					const figure = document.createElement('figure');
					const canvas = document.createElement('canvas');

					canvas.width = video.videoWidth;
					canvas.height = video.videoHeight;
					canvas.getContext('2d').drawImage(video, 0, 0);
					figure.append(`${time.toFixed(1)} s`, canvas);
					document.querySelector('main').append(figure);
				}
			},
			{
				source: `data:video/webm;base64,${readFileSync(webm).toString('base64')}`,
				times: [0.05, 0.2, 0.4, 0.6, 0.8, 0.95].map((part) => part * seconds),
			},
		);

		return await page.screenshot({ fullPage: true, type: 'jpeg', quality: 80 });
	} finally {
		await close();
	}
}

/**
 * Converts the WebM to MP4 where `ffmpeg` can, and keeps the WebM otherwise. GitHub shows both.
 *
 * @param {string} webm The recording.
 * @param {string} folder Folder for the MP4.
 * @returns {Promise<{ file: string, note: string | null }>} The video to publish, and why it is not an MP4.
 */
export async function toPublishedVideo(webm, folder) {
	const mp4 = join(folder, 'demo.mp4');
	const encoders = await run('ffmpeg', ['-hide_banner', '-encoders']);
	let note = encoders.missing ? '`ffmpeg` is not installed' : '`ffmpeg` has no H.264 encoder';

	if (encoders.stdout.includes('libx264')) {
		for (const quality of QUALITIES) {
			const args = ['-y', '-i', webm, '-c:v', 'libx264', '-crf', String(quality), '-preset', 'medium'];
			const even = [
				'-vf',
				'pad=ceil(iw/2)*2:ceil(ih/2)*2',
				'-pix_fmt',
				'yuv420p',
				'-movflags',
				'+faststart',
				'-an',
			];
			const { status, stderr } = await run('ffmpeg', [...args, ...even, mp4]);

			if (status !== 0) {
				note = `\`ffmpeg\` failed: ${stderr.trim().split('\n').at(-1)}`;
				rmSync(mp4, { force: true });
				break;
			}

			if (statSync(mp4).size < MAX_VIDEO_BYTES) {
				return { file: mp4, note: null };
			}
		}
	}

	if (statSync(webm).size >= MAX_VIDEO_BYTES) {
		throw new CliError(`the demo is ${statSync(webm).size} bytes, over the limit of ${MAX_VIDEO_BYTES}`);
	}

	return { file: webm, note };
}
