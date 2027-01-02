// Records the real output of a demo's commands, draws frames of the video for a person to review, and turns the video
// into the file to publish.
import { readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CliError } from '../core/cli-error.mjs';
import { run } from '../core/processes/processes.mjs';
import { cleanOutput } from '../core/text/guard.mjs';
import { openPage } from './browser.mjs';

/** The published video is smaller than this. */
export const MAX_VIDEO_BYTES = 10_000_000;

/** The longest a demo may be. */
export const MAX_SECONDS = 60;

/** A pause in a terminal recording longer than this is shortened. */
const LONGEST_PAUSE_MS = 1000;

/** How long a command of the demo may run before it is stopped. */
const COMMAND_LIMIT_MS = 120_000;

/** Quality levels of `-crf` tried in turn until the MP4 fits. A higher one makes a smaller file. */
const QUALITIES = [23, 28, 34];

/**
 * Output of a real command, piece by piece.
 *
 * @typedef {{ command: string, status: number | null, ms: number, pieces: { at: number, text: string }[], redacted: string[] }} TerminalRecording
 */

/**
 * Runs a command and records what it prints and when. Private values and the run's own folder are
 * replaced before anything else sees the output.
 *
 * @param {string} command Command line.
 * @param {{ cwd: string, env: NodeJS.ProcessEnv, limits?: string[], runDir: string }} options Where and how it runs, and
 *     the words of the program that limits what it reaches.
 * @returns {Promise<TerminalRecording>} The recording.
 */
export async function recordCommand(command, { cwd, env, limits, runDir }) {
	const started = performance.now();
	const raw = { stdout: [], stderr: [] };
	const result = await run(command, [], {
		cwd,
		env,
		shell: true,
		limits,
		timeoutMs: COMMAND_LIMIT_MS,
		onOutput: (text, stream) => raw[stream].push({ at: performance.now() - started, text }),
	});

	if (result.timedOut) {
		throw new CliError(`\`${command}\` ran for over ${COMMAND_LIMIT_MS / 60_000} minutes`);
	}

	const streams = Object.values(raw).map((pieces) => cleanPieces(pieces, { [cwd]: '.', [runDir]: '~' }, env));

	return {
		command,
		status: result.status,
		ms: result.ms,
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
function cleanPieces(pieces, folders, env) {
	const lines = toLines(pieces).map(({ at, text }) => ({ at, ...cleanOutput(text, folders, env) }));
	const whole = cleanOutput(pieces.map(({ text }) => text).join(''), folders, env);
	const isComplete = lines.map(({ text }) => text).join('') === whole.text;

	return {
		pieces: isComplete ? lines.map(({ at, text }) => ({ at, text })) : [{ at: pieces.at(-1).at, text: whole.text }],
		found: whole.found,
	};
}

/**
 * Turns recorded times into replay times, shortening long pauses, and then all of them alike when the whole is too long.
 *
 * @param {{ at: number, text: string }[]} pieces Output with the time each piece appeared.
 * @param {number} [mostMs] The longest replay.
 * @returns {{ timeline: { at: number, text: string }[], shortened: boolean }} The same output with replay
 *     times, and whether any pause was shortened.
 */
export function replayTimes(pieces, mostMs = Infinity) {
	let clock = 0;
	let previous = 0;
	let shortened = false;
	const timeline = pieces.map(({ at, text }) => {
		const gap = at - previous;

		shortened ||= gap > LONGEST_PAUSE_MS;
		clock += Math.min(gap, LONGEST_PAUSE_MS);
		previous = at;

		return { at: clock, text };
	});

	const rate = Math.min(1, mostMs / clock);

	return {
		timeline: timeline.map(({ at, text }) => ({ at: Math.round(at * rate), text })),
		shortened: shortened || rate < 1,
	};
}

/**
 * Draws frames of a recording on one picture, so that a person can check it at a glance.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} webm The recording.
 * @param {number[]} times When each frame is, in seconds.
 * @returns {Promise<Buffer>} A JPEG with every frame under its time.
 */
export async function drawFrames(browser, webm, times) {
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
				times,
			},
		);

		return await page.screenshot({ fullPage: true, type: 'jpeg', quality: 80 });
	} finally {
		await close();
	}
}

/**
 * Converts the WebM to MP4 where `ffmpeg` can, and keeps the WebM otherwise. A WebM that is too large is made again once.
 *
 * @param {string} webm The recording.
 * @param {string} folder Folder for the MP4.
 * @param {() => Promise<void>} shrink Writes the recording again, small enough to publish.
 * @returns {Promise<{ file: string, note: string | null }>} The video to publish, and why it is not an MP4.
 */
export async function toPublishedVideo(webm, folder, shrink) {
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
				'-r',
				'30',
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

			note = `its MP4 was over ${MAX_VIDEO_BYTES / 1_000_000} MB`;
		}
	}

	if (statSync(webm).size >= MAX_VIDEO_BYTES) {
		await shrink();
	}

	if (statSync(webm).size >= MAX_VIDEO_BYTES) {
		throw new CliError(`the demo is ${statSync(webm).size} bytes, over the limit of ${MAX_VIDEO_BYTES}`);
	}

	return { file: webm, note };
}
