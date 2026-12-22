// Records a demo of several scenes as one video on one page: cards, replayed commands, pages, pictures and text.
import { escapeHtml } from '../../render/page.mjs';
import { CliError } from '../core/cli-error.mjs';
import { openPage } from './browser.mjs';
import { followSteps, visit } from './capture.mjs';
import { coverEmails } from './cover-emails.mjs';
import { ACTION_STYLE, ENDING_MS, MAX_SECONDS, STEP_PAUSE_MS, replayTimes } from './record-demo.mjs';

/** Size of the video. */
const SIZE = { width: 1280, height: 800 };

/** How long the title of a page stays over it, and how long a page without steps stays. */
const TITLE_MS = 1500;
const LOOK_MS = 3500;

/** The longest replay of one command. Its real time is in the demo's text. */
const REPLAY_MS = 12_000;

/** Returns how long a person needs for a text, within limits. */
const readingMs = (text) => Math.min(5000, 1800 + 12 * text.length);

const STYLE = `
	body{margin:0;height:100vh;box-sizing:border-box;display:flex;flex-direction:column;gap:20px;padding:32px 40px;
		background:#f6f8fa;color:#1f2328;font:18px/1.5 system-ui,sans-serif}
	h1{margin:0;font-size:26px;line-height:1.3}
	pre{margin:0;flex:1;min-height:0;box-sizing:border-box;padding:20px 24px;overflow:hidden;border-radius:12px;
		font:20px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
	.terminal{background:#0d1117;color:#f0f6fc}.file{background:#fff;border:1px solid #d1d9e0}
	.card{margin:auto;max-width:960px;padding:40px 48px;border:1px solid #d1d9e0;border-radius:16px;background:#fff}
	.card pre{margin-top:24px;padding:20px 24px;background:#ddf4ff;border-left:6px solid #0969da;font-size:26px}
	.card p{margin:20px 0 0;color:#59636e;font-size:20px}
	img{flex:1;min-height:0;min-width:0;object-fit:contain}`;

/**
 * One scene, ready to be shown.
 *
 * @typedef {{ title: string } & (
 *     | { kind: 'text', text: string, note?: string }
 *     | { kind: 'cli', recording: import('./record-demo.mjs').TerminalRecording }
 *     | { kind: 'page', url: string, steps: import('./capture.mjs').Step[], colorScheme?: 'light' | 'dark' }
 *     | { kind: 'picture', data: string }
 *     | { kind: 'lines', text: string }
 * )} Scene
 */

/** Follows steps, and says which one the page could not do. */
async function mustFollow(page, steps, pauseMs) {
	const failed = (await followSteps(page, steps, pauseMs)).find(({ status }) => status === 'failed');

	if (failed) {
		throw new CliError(`head could not do \`${failed.title}\`: ${failed.actual}`);
	}
}

/** Shows a page that this file draws. */
async function draw(page, body) {
	await page.goto('about:blank');
	await page.setContent(`<!doctype html><style>${STYLE}</style>${body}`);
}

/** How each kind of scene plays. */
const PLAY = {
	async text(page, { title, text, note = '' }) {
		await draw(
			page,
			`<div class="card"><h1>${escapeHtml(title)}</h1><pre>${escapeHtml(text)}</pre>${note && `<p>${escapeHtml(note)}</p>`}</div>`,
		);
		await page.waitForTimeout(readingMs(title + text + note));
	},

	async cli(page, { title, recording }) {
		await draw(
			page,
			`<h1>${escapeHtml(title)}</h1><pre class="terminal">$ ${escapeHtml(recording.command)}\n\n</pre>`,
		);
		await page.waitForTimeout(STEP_PAUSE_MS);
		await page.evaluate(async (timeline) => {
			const screen = document.querySelector('pre');
			const started = performance.now();

			for (const { at, text } of timeline) {
				await new Promise((done) => setTimeout(done, at - (performance.now() - started)));
				screen.append(text);
				screen.scrollTop = screen.scrollHeight;
			}
		}, replayTimes(recording.pieces, REPLAY_MS).timeline);
		await page.waitForTimeout(readingMs(recording.pieces.map(({ text }) => text).join('')));
	},

	async page(page, { title, url, steps, colorScheme = 'light' }) {
		await page.emulateMedia({ colorScheme });
		await visit(page, url);
		await page.screencast.showChapter(title, { duration: TITLE_MS });
		await page.waitForTimeout(TITLE_MS);

		const shown = steps.filter(({ action }) => action !== 'store');

		await mustFollow(page, shown, STEP_PAUSE_MS);
		await page.waitForTimeout(shown.length > 0 ? ENDING_MS : LOOK_MS);
	},

	async picture(page, { title, data }) {
		await draw(page, `<h1>${escapeHtml(title)}</h1><img alt="" src="${escapeHtml(data)}">`);
		await page.waitForTimeout(LOOK_MS);
	},

	async lines(page, { title, text }) {
		await draw(page, `<h1>${escapeHtml(title)}</h1><pre class="file">${escapeHtml(text)}</pre>`);
		await page.waitForTimeout(Math.max(LOOK_MS, readingMs(text)));
	},
};

/**
 * Records the scenes in order as one video. Every page is opened once before the video starts, to store the values
 * that its steps store and to let a development server compile it.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {Scene[]} scenes The scenes.
 * @param {string} file Where to write the WebM.
 * @returns {Promise<{ seconds: number, ends: number[], emails: number }>} Its length, when each scene ends, and how many
 *     email addresses were covered.
 * @throws {CliError} When a scene cannot be shown, or when all of them together are too long.
 */
export async function recordScenes(browser, scenes, file) {
	const { page, close } = await openPage(browser, { viewport: SIZE, motion: true });
	const about = async (index, work) => {
		try {
			return await work();
		} catch (error) {
			throw error instanceof CliError
				? new CliError(`scene ${index + 1} ("${scenes[index].title}"): ${error.message}`)
				: error;
		}
	};

	try {
		const countEmails = await coverEmails(page);

		for (const [index, { url, steps = [] }] of scenes.entries()) {
			if (url) {
				await about(index, async () => {
					await visit(page, url);
					await mustFollow(
						page,
						steps.filter(({ action }) => action === 'store'),
						0,
					);
				});
			}
		}

		await page.goto('about:blank');
		await page.screencast.start({ path: file, size: SIZE });

		const started = performance.now();
		const ends = [];

		await page.screencast.showActions(ACTION_STYLE);

		for (const [index, scene] of scenes.entries()) {
			await about(index, () => PLAY[scene.kind](page, scene));
			ends.push((performance.now() - started) / 1000);
		}

		await page.screencast.stop();

		if (ends.at(-1) > MAX_SECONDS) {
			const lengths = ends.map((end, index) => `${Math.round(end - (ends[index - 1] ?? 0))}`);

			throw new CliError(
				`the demo is longer than ${MAX_SECONDS} seconds; its scenes take ${lengths.join(', ')} seconds. Use fewer scenes or steps`,
			);
		}

		return { seconds: ends.at(-1), ends, emails: countEmails() };
	} finally {
		await close();
	}
}
