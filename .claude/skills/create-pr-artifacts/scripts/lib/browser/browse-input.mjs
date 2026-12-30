// Draws a file browser that shows the input of a demo, and uses it as a person would.
import { escapeHtml } from '../../render/text/html.mjs';
import { requireSteps } from './capture.mjs';
import { followVisibly } from './film-steps.mjs';

/** The shortest time between two rows of the list, and between two lines of a file. */
const ROW_MS = 70;
const LINE_MS = 75;

/** Room that the page needs around the text of a file, and the space of one letter and one line, as shares of its size. */
const FILE = { beside: 590, above: 200, letter: 0.602, line: 1.6, least: 15, most: 26 };

/** The look of the file browser. The line that matters is marked slowly, as with a pen, for a viewer to read it. */
export const BROWSER_STYLE = `
	.files{flex:1;display:grid;grid-template:88px 1fr / 470px 1fr;font-size:24px;min-width:0}
	.files header{grid-column:1/3;display:flex;align-items:center;padding:0 36px;background:#f6f8fa;border-bottom:2px solid #d1d9e0;font-weight:600}
	.files nav{padding:22px 16px;border-right:2px solid #d1d9e0;background:#fbfcfd;overflow:hidden}
	.files .row{display:flex;gap:12px;align-items:center;padding:7px 14px;border-radius:10px;opacity:0;white-space:nowrap;overflow:hidden}
	.files .row.shown{opacity:1}.files .row[data-open]:hover{background:#c8e1ff}.files .row.open,.files .row.open:hover{background:#0969da;color:#fff}
	.files .row i{flex:none;width:22px;height:17px;border-radius:3px;background:#54aeff}
	.files .row.file i{width:16px;height:21px;margin:0 3px;background:#fff;border:2px solid #818b98;box-sizing:border-box}
	.files .more{padding:10px 14px;color:#59636e}
	.files section{min-width:0;overflow:hidden}.files h1{margin:0;padding:20px 32px;font-size:24px;border-bottom:2px solid #eaeef2}
	.files h1:empty{visibility:hidden}
	.files ol{margin:0;padding:18px 0;list-style:none;font-family:ui-monospace,Menlo,Consolas,monospace;line-height:${FILE.line}}
	.files li{display:flex;white-space:pre;border-left:8px solid transparent}
	.files li b{flex:none;width:3.2em;padding-right:1.2em;text-align:right;font-weight:400;color:#818b98}
	.files li.look{background:#fff8c5;border-color:#d4a72c}.files li.look.seen{background:linear-gradient(#ffd84d,#ffd84d) no-repeat #fff8c5;animation:mark 1s linear both}
	@keyframes mark{from{background-size:0 100%}to{background-size:100% 100%}}`;

/** Returns the text size at which the lines of a file fit on a page. */
function sizeOf({ lines }, { width, height }) {
	const longest = Math.max(...lines.map(({ length }) => length)) + 6;
	const fitting = Math.min(
		(width - FILE.beside) / (longest * FILE.letter),
		(height - FILE.above) / (lines.length * FILE.line),
	);

	return Math.round(Math.min(FILE.most, Math.max(FILE.least, fitting)));
}

/**
 * Returns the page of the file browser, before any file is open.
 *
 * @param {Pick<Awaited<ReturnType<typeof import('../builders/read-input.mjs').readInput>>, 'path' | 'rows' | 'more' | 'opened'>} input
 *     What it shows.
 * @returns {string} The content of the page's body.
 */
export function drawInput({ path, rows, more, opened }) {
	const list = rows.map((row) => {
		const index = opened.findIndex(({ file }) => file === row.path);
		const opens = index === -1 ? '' : ` data-open="${index}"`;

		return `<div class="row${row.isFolder ? '' : ' file'}"${opens} style="margin-left:${row.depth * 26}px"><i></i>${escapeHtml(row.name)}</div>`;
	});
	const rest = more > 0 ? `<div class="more">and ${more} more ${more === 1 ? 'file' : 'files'}</div>` : '';

	return `<div class="files"><header>${escapeHtml(path)}</header><nav>${list.join('')}${rest}</nav><section><h1></h1><ol></ol></section></div>`;
}

/** Makes the rows open their files, line by line. Runs inside the page, so it uses nothing from this file. */
function openOnClick({ opened, lineMs }) {
	const [title, list] = [document.querySelector('h1'), document.querySelector('ol')];

	for (const row of document.querySelectorAll('[data-open]')) {
		row.addEventListener('click', async () => {
			const { file, from, lines, look, size } = opened[row.dataset.open];

			document.querySelector('.row.open')?.classList.remove('open');
			row.classList.add('open');
			title.textContent = file;
			list.replaceChildren();
			list.style.fontSize = `${size}px`;

			for (const [index, line] of lines.entries()) {
				const item = document.createElement('li');
				const number = document.createElement('b');

				number.textContent = from + index;
				item.append(number, line);
				list.append(item);
				await new Promise((done) => setTimeout(done, lineMs));
			}

			const wanted = list.children[look];

			wanted.classList.add('look');
			wanted.addEventListener('mouseenter', () => wanted.classList.add('seen'));
		});
	}
}

/**
 * Lets the rows of the list appear, then opens each file and points at the line that matters.
 *
 * @param {import('playwright-core').Page} page The page of {@link drawInput}.
 * @param {Parameters<typeof drawInput>[0]} input What it shows.
 * @returns {Promise<import('./film-steps.mjs').ActionLog>} When and where the pointer did something.
 */
export async function browseInput(page, { opened }) {
	await page.evaluate(openOnClick, {
		opened: opened.map((file) => ({ ...file, size: sizeOf(file, page.viewportSize()) })),
		lineMs: LINE_MS,
	});
	await page.evaluate(async (rowMs) => {
		for (const row of document.querySelectorAll('.row')) {
			row.classList.add('shown');
			await new Promise((done) => setTimeout(done, rowMs));
		}
	}, ROW_MS);

	const { results, log } = await followVisibly(
		page,
		opened.flatMap((_, index) => [
			{ action: 'click', selector: `[data-open="${index}"]` },
			{ action: 'hover', selector: '.look' },
		]),
	);

	requireSteps(results);

	return log;
}
