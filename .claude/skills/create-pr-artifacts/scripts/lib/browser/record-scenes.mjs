// Films the scenes of a demo, each as a clip of its own: prompts and commands that are typed, output that arrives, and
// pages that are used. The stage makes one video of the clips.
import { escapeHtml } from '../../render/text/html.mjs';
import { CliError } from '../core/cli-error.mjs';
import { closeAll, openAll } from '../core/open-all.mjs';
import { BROWSER_STYLE, browseInput, drawInput } from './browse-input.mjs';
import { openPage } from './browser.mjs';
import { VIEWPORTS, followSteps, requireSteps, visit } from './capture.mjs';
import { coverEmails } from './cover-emails.mjs';
import { followVisibly } from './film-steps.mjs';
import { replayTimes } from './record-demo.mjs';

/** Size of a filmed page. It is larger than the page's place in the video, so that the camera can move closer. */
export const FILMED = { width: 1600, height: 1000 };

/** Size of a filmed page when two stand side by side. */
export const PANE = { width: 960, height: 640 };

/**
 * Size of a filmed web page that a command made. It is smaller than the page's place in the video, so that text which
 * was written for a screen can be read in a player.
 */
export const RESULT = { width: 960, height: 600 };

/** Quality of a clip's pictures, out of 100. */
const QUALITY = 90;

/** The shortest time between two pictures of a clip. */
const FRAME_MS = 28;

/** How long a scene stands before anything happens in it, and after everything did. */
const OPENING_MS = 500;
const CLOSING_MS = 1100;

/** How long a page without steps is watched. */
const WATCH_MS = 5000;

/** How long a picture is shown. */
const PICTURE_MS = 1800;

/** Typing speed on a card, and the longest that a whole text may take. */
const LETTER_MS = 45;
const TYPING_LIMIT_MS = 2600;

/** The shortest time between two lines of output. */
const LINE_MS = 110;

/** The longest replay of one command, and of one whose result a later scene shows. */
const REPLAY_MS = 9000;
const BRIEF_REPLAY_MS = 2000;

const STYLE = `
	body{margin:0;height:100vh;box-sizing:border-box;display:flex;background:#fff;color:#1f2328;font:30px/1.5 system-ui,sans-serif}
	pre{margin:0;flex:1;box-sizing:border-box;padding:44px 52px;overflow:hidden;font:30px/1.55 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
	.terminal{background:#0d1117;color:#f0f6fc}.terminal b{color:#7ee787;font-weight:600}
	.card{margin:auto;width:1240px}.card pre{padding:min(48px,4.8vh) 56px;border:3px solid #0969da;border-radius:24px;background:#f6f8fa;font-size:min(52px,5.2vh);line-height:1.4}
	.card p{margin:min(32px,3.2vh) 8px 0;font-size:min(30px,3vh);color:#59636e;opacity:0;transition:opacity .4s}.card p.shown{opacity:1}
	.typed::after{content:"";display:inline-block;width:.12em;height:1.1em;margin-left:.08em;vertical-align:-.18em;background:#0969da}
	img{margin:auto;max-width:94%;max-height:94%;object-fit:contain}${BROWSER_STYLE}`;

/**
 * One scene, ready to be filmed.
 *
 * @typedef {{ title: string, change?: string } & (
 *     | { kind: 'text', text: string, note?: string }
 *     | { kind: 'cli', recording: import('./record-demo.mjs').TerminalRecording, made?: string[] }
 *     | { kind: 'page', url: string, steps: import('./capture.mjs').Step[], colorScheme?: 'light' | 'dark', size?: 'desktop' | 'phone', isResult?: boolean, usesServiceWorkers?: boolean, setup?: import('./scene-setup.mjs').Setup }
 *     | ({ kind: 'input' } & Parameters<typeof drawInput>[0])
 *     | { kind: 'picture', data: string }
 *     | { kind: 'lines', text: string }
 * )} Scene
 */

/**
 * A filmed scene. Every time is in milliseconds from its start.
 *
 * @typedef {object} Clip
 * @property {string} title What it shows.
 * @property {string} [change] What is different in it after the pull request.
 * @property {{ width: number, height: number }} size Size of its pictures.
 * @property {number} length Its length.
 * @property {{ at: number, data: Buffer }[]} frames JPEG pictures, each shown until the next. The first is at 0.
 * @property {import('./film-steps.mjs').ActionLog} log What was done, and where.
 * @property {boolean} follow Whether the camera follows what is done.
 */

/** Size of filmed output in a page of full width, and the space that one letter and one line of it take. */
const TEXT = { least: 28, most: 44, letter: 0.602, line: 1.55 };

/** Returns the largest text size at which everything fits on the page, within limits. */
function textSize(page, text) {
	const { width, height } = page.viewportSize();
	const scale = width / FILMED.width;
	const lines = text.split('\n');
	const longest = Math.max(...lines.map(({ length }) => length));
	const fitting = Math.min((width - 110) / (longest * TEXT.letter), (height - 100) / (lines.length * TEXT.line));

	return Math.round(Math.min(TEXT.most, Math.max(TEXT.least * Math.max(scale, 0.7), fitting)));
}

/**
 * Returns when each piece of a command's output appears in the video.
 *
 * @param {{ recording: import('./record-demo.mjs').TerminalRecording, made?: string[] }} scene The command, with the files
 *     of later scenes that it made. A viewer sees those next, so its own output is then brief.
 * @returns {{ timeline: { at: number, text: string }[], shortened: boolean, mostMs: number }} The output, whether any pause
 *     was shortened, and the longest that it may take.
 */
export function replayOf({ recording, made = [] }) {
	const mostMs = made.length > 0 ? BRIEF_REPLAY_MS : REPLAY_MS;

	return { ...replayTimes(recording.pieces, mostMs), mostMs };
}

/** Shows a page that this file draws. */
async function draw(page, body) {
	await page.goto('about:blank');
	await page.setContent(`<!doctype html><style>${STYLE}</style>${body}`);
}

/**
 * Shows a picture on a page.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {{ data: string }} picture Its data URI.
 */
export function showPicture(page, { data }) {
	return draw(page, `<img alt="" src="${escapeHtml(data)}">`);
}

/**
 * Shows the empty card of a text on a page.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {{ note?: string }} scene What stands below the text.
 */
export function showText(page, { note = '' }) {
	return draw(page, `<div class="card"><pre class="typed"></pre>${note && `<p>${escapeHtml(note)}</p>`}</div>`);
}

/** Types a text into the element with the class `typed`. */
async function type(page, text) {
	const pause = Math.min(LETTER_MS, TYPING_LIMIT_MS / text.length);

	await page.evaluate(
		async ({ text, pause }) => {
			const field = document.querySelector('.typed');
			const started = performance.now();
			const letters = [...text];
			let shown = 0;

			while (shown < letters.length) {
				await new Promise((done) => requestAnimationFrame(done));
				shown = Math.min(letters.length, Math.ceil((performance.now() - started) / pause));
				field.textContent = letters.slice(0, shown).join('');
			}
		},
		{ text, pause },
	);
}

/** Adds each text of a timeline at its time, and keeps the end in view. */
function play(page, timeline) {
	return page.evaluate(async (timeline) => {
		const screen = document.querySelector('pre');
		const started = performance.now();

		for (const { at, text } of timeline) {
			await new Promise((done) => setTimeout(done, at - (performance.now() - started)));
			screen.append(text);
			screen.scrollTo({ top: screen.scrollHeight, behavior: 'smooth' });
		}
	}, timeline);
}

/** Returns lines with the time at which each appears, no two at once and none later than `mostMs`. */
function spread(pieces, mostMs) {
	let last = 0;
	const lines = pieces
		.flatMap(({ at, text }) => (text.match(/[^\n]*\n|[^\n]+$/g) ?? []).map((line) => ({ at, text: line })))
		.map(({ at, text }) => {
			last = Math.max(at, last + LINE_MS);

			return { at: last, text };
		});
	const rate = Math.min(1, mostMs / last);

	return lines.map(({ at, text }) => ({ at: at * rate, text }));
}

/** How each kind of scene is got ready, and what happens while it is filmed. */
const SCENES = {
	text: {
		ready: showText,
		async act(page, { text }) {
			await type(page, text);
			await page.evaluate(() => document.querySelector('p')?.classList.add('shown'));
		},
	},
	cli: {
		ready: (page, { recording }) =>
			draw(
				page,
				`<pre class="terminal" style="font-size:${textSize(page, `$ ${recording.command}\n\n${recording.pieces.map(({ text }) => text).join('')}`)}px">$ <b class="typed"></b></pre>`,
			),
		async act(page, scene) {
			const { timeline, mostMs } = replayOf(scene);

			await type(page, scene.recording.command);
			await page.waitForTimeout(250);
			await page.evaluate(() => {
				document.querySelector('.typed').className = '';
				document.querySelector('pre').append('\n\n');
			});
			await play(page, spread(timeline, mostMs));
		},
	},
	page: {
		async ready(page, { url, colorScheme = 'light', setup }) {
			await page.emulateMedia({ colorScheme });
			await visit(page, url, setup);
		},
		async act(page, { steps }) {
			const { results, log } = await followVisibly(
				page,
				steps.filter(({ action }) => action !== 'store'),
			);

			requireSteps(results);

			if (results.length === 0) {
				await page.waitForTimeout(WATCH_MS);
			}

			return log;
		},
	},
	input: {
		ready: (page, input) => draw(page, drawInput(input)),
		act: browseInput,
	},
	picture: {
		ready: showPicture,
		act: (page) => page.waitForTimeout(PICTURE_MS),
	},
	lines: {
		ready: (page, { text }) => draw(page, `<pre style="font-size:${textSize(page, text)}px"></pre>`),
		act: (page, { text }) => play(page, spread([{ at: 0, text }], REPLAY_MS)),
	},
};

/**
 * Films a page while something happens on it.
 *
 * @param {import('playwright-core').Page} page The page, ready to be shown.
 * @param {{ title: string, change?: string, follow: boolean }} about What the clip shows, what is different in it, and
 *     whether the camera follows it.
 * @param {() => Promise<import('./film-steps.mjs').ActionLog | void>} act What happens.
 * @returns {Promise<Clip>} The clip.
 */
export async function film(page, { title, change, follow }, act) {
	const size = page.viewportSize();
	const first = await page.screenshot({ type: 'jpeg', quality: QUALITY, animations: 'allow', caret: 'initial' });
	const started = Date.now();
	const frames = [{ at: 0, data: first }];

	await page.screencast.start({
		size,
		quality: QUALITY,
		onFrame({ data, timestamp }) {
			const [before, last] = frames.slice(-2);
			const at = Math.max(1, timestamp - started);

			// A picture between two that are close to it is dropped. One that stands for longer is what a viewer sees.
			if (last && last.at - before.at < FRAME_MS && at - last.at < FRAME_MS) {
				frames.pop();
			}

			frames.push({ at, data });
		},
	});
	await page.waitForTimeout(OPENING_MS);

	const log = (await act()) ?? { pointer: [], steps: [], keys: [] };

	await page.waitForTimeout(CLOSING_MS);
	await page.screencast.stop();
	// A busy computer can deliver a picture after a later one.
	frames.sort((one, other) => one.at - other.at);

	const fromStart = (entries) => entries.map((entry) => ({ ...entry, at: entry.at - started }));

	return {
		title,
		change,
		size,
		length: Date.now() - started,
		frames,
		log: {
			pointer: fromStart(log.pointer),
			steps: fromStart(log.steps),
			keys: fromStart(log.keys),
			isFinger: log.isFinger,
		},
		follow,
	};
}

/** Returns the kind of window that a scene plays in. */
const windowOf = ({ size, isResult }) => (isResult ? 'result' : size === 'phone' ? 'phone' : 'usual');

/**
 * Opens the pages that scenes play on: one for all scenes at the usual size, one that acts as a phone for those at phone
 * size, and a smaller one for web pages that a command made. Each keeps what its own scenes store, as devices do.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {Scene[]} scenes The scenes.
 * @param {{ width: number, height: number }} size The usual size.
 * @param {{ motion?: boolean }} [options] Whether to keep animation.
 * @returns {Promise<{ pages: import('playwright-core').Page[], pageOf: (scene: Scene) => import('playwright-core').Page, close: () => Promise<void> }>}
 *     The pages, which of them a scene plays on, and how to close them.
 */
export async function openPages(browser, scenes, size, options = {}) {
	const serviceWorkers = scenes.some(({ usesServiceWorkers }) => usesServiceWorkers);
	const sizes = { usual: size, phone: VIEWPORTS.mobile, result: RESULT };
	const windows = [...new Set(scenes.map(windowOf))];
	const opened = await openAll(
		windows.map((window) => () => {
			const mobile = window === 'phone';

			return openPage(browser, { ...options, viewport: sizes[window], mobile, serviceWorkers });
		}),
	);

	return {
		pages: opened.map(({ page }) => page),
		pageOf: (scene) => opened[windows.indexOf(windowOf(scene))].page,
		close: () => closeAll(opened),
	};
}

/**
 * Films scenes in order. Every page is opened once before the first clip, to store the values that its steps
 * store and to let a development server compile it.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {Scene[]} scenes The scenes.
 * @param {{ width: number, height: number }} [size] Size of a page that is not at phone size.
 * @param {number} [before] How many scenes of the demo come before these, for an error to name the right one.
 * @returns {Promise<{ clips: Clip[], emails: number, personal: import('../core/text/private-data.mjs').Personal[], answers: string[] }>}
 *     The clips, how many email addresses were covered, what else they show that can be about a real person, and which pages
 *     answered with an error of the client, such as 404.
 * @throws {CliError} When a scene cannot be shown. Its `step` describes the step that the page could not do, if any.
 */
export async function filmScenes(browser, scenes, size = FILMED, before = 0) {
	const { pages, pageOf, close } = await openPages(browser, scenes, size, { motion: true });
	const about = async (index, work) => {
		try {
			return await work();
		} catch (error) {
			throw error instanceof CliError
				? Object.assign(
						new CliError(`scene ${before + index + 1} ("${scenes[index].title}"): ${error.message}`),
						{
							step: error.step,
						},
					)
				: error;
		}
	};

	try {
		const covers = await Promise.all(pages.map(coverEmails));
		const answers = new Set();

		for (const [index, scene] of scenes.entries()) {
			const { url, steps = [] } = scene;
			const page = pageOf(scene);

			if (url) {
				await about(index, async () => {
					const status = await visit(page, url);
					const { pathname } = new URL(url);
					const answer = `\`${pathname}\` answered with status ${status}`;

					if (status >= 500) {
						throw Object.assign(new CliError(answer), { step: `open ${pathname}` });
					}

					if (status >= 400) {
						answers.add(answer);
					}

					requireSteps(
						await followSteps(
							page,
							steps.filter(({ action }) => action === 'store'),
						),
					);
				});
			}
		}

		const clips = [];

		for (const [index, scene] of scenes.entries()) {
			const { ready, act } = SCENES[scene.kind];
			const page = pageOf(scene);

			clips.push(
				await about(index, async () => {
					await ready(page, scene);

					const { title, change, kind } = scene;

					return film(page, { title, change, follow: kind === 'page' }, () => act(page, scene));
				}),
			);
		}

		return {
			clips,
			emails: covers.reduce((sum, { emails }) => sum + emails(), 0),
			personal: covers.flatMap(({ personal }) => personal()),
			answers: [...answers],
		};
	} finally {
		await close();
	}
}
