// The shell every HTML artifact shares: GitHub's light and dark colours, the heading, and the footer.
// GitHub shows a page in a frame without scripts or network, so controls are CSS or inline handlers.
import { shortSha } from '../lib/core/short-sha.mjs';
import { brandOf, lookStyle } from './look.mjs';
import { describeOrigin } from './origin.mjs';

/**
 * What a page needs to know about the pull request.
 *
 * @typedef {object} PullRequest
 * @property {string} repo `owner/name`.
 * @property {number} number Pull request number.
 * @property {{ model: string, tool?: string, effort?: string }} [madeWith] The AI model that filled in the data, and what it ran in.
 * @property {string} title Its title.
 * @property {string} baseRef Target branch.
 * @property {string} baseSha Merge base.
 * @property {string} headSha Head commit.
 * @property {import('../lib/project/find-look.mjs').Look | null} [look] Look of the project that the page is about, over the
 *     standard one.
 */

/** Least height of a control on a touch screen in pixels. */
export const LEAST_TOUCH = 44;

/** Escapes a value for HTML text and quoted attributes. */
export function escapeHtml(value) {
	return String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/** Escapes text and shows each part between backticks as code. */
export function inlineCode(text) {
	return escapeHtml(text).replace(/`([^`]+)`/g, '<code translate="no">$1</code>');
}

/** Returns a count with its noun, for example `1 file` or `2 files`. */
export function plural(count, noun) {
	return `${count.toLocaleString('en-CA')} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * Returns the address of a file, or of some of its lines, at a commit.
 *
 * @param {string} repo `owner/name`.
 * @param {string} sha Commit SHA.
 * @param {string} path Path in the repository.
 * @param {[number, number]} [lines] First and last line.
 * @returns {string} A GitHub address.
 */
export function fileUrl(repo, sha, path, lines) {
	const encoded = path.split('/').map(encodeURIComponent).join('/');

	return `https://github.com/${repo}/blob/${sha}/${encoded}${lines ? `#L${lines[0]}-L${lines[1]}` : ''}`;
}

/** The mark of made-up data, which stands beside every place that shows some. */
export const MADE_UP = '<span class="chip chip--amber">Made-up data</span>';

/**
 * Marks what is made up right where it is shown, so that nobody takes it for something that was measured.
 *
 * @param {string} about What is made up, with code in backticks.
 * @returns {string} HTML.
 */
export function renderMadeUp(about) {
	return `<p class="made-up">${MADE_UP} <span>${inlineCode(about)}</span></p>`;
}

const STYLE = `
:root{color-scheme:light dark;accent-color:var(--accent);
	--page:light-dark(#f6f8fa,#010409);--card:light-dark(#fff,#0d1117);--inset:light-dark(#f6f8fa,#151b23);
	--line:light-dark(#d1d9e0,#3d444d);--fg:light-dark(#1f2328,#f0f6fc);--muted:light-dark(#59636e,#9198a1);
	--accent:light-dark(#0969da,#58a6ff);--accent-bg:light-dark(#ddf4ff,#142a48);
	--green:light-dark(#116329,#56d364);--green-bg:light-dark(#dafbe1,#142e20);
	--amber:light-dark(#7d4e00,#e3b341);--amber-bg:light-dark(#fff8c5,#382a12);
	--red:light-dark(#a40e26,#ff7b72);--red-bg:light-dark(#ffebe9,#3c1618)}
*{box-sizing:border-box}
body{margin:0;padding:14px;background:var(--page);color:var(--fg);font:14px/1.5 system-ui,sans-serif}
a{color:var(--accent);text-underline-offset:.15em}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
h1,h2,h3,p,ul,ol,figure{margin:0}
code,pre{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:max(12px,.9em)}
code{overflow-wrap:anywhere}
small{font-size:12px}
main{max-width:1080px;margin:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px;min-width:0}
.kicker{color:var(--muted);font-size:12px;font-weight:600}
h1{margin:2px 0 6px;font-size:clamp(21px,4vw,28px);line-height:1.2;letter-spacing:-.02em;text-wrap:balance}
h2{font-size:16px;margin-bottom:10px}
h3{font-size:14px}
.lede{max-width:75ch}
.muted,footer{color:var(--muted)}
.row{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}
.chips{margin-top:12px}
.chip{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--line);border-radius:999px;padding:2px 9px;font-size:12px;font-weight:600;background:var(--inset)}
.chip--green{color:var(--green);background:var(--green-bg)}
.chip--amber{color:var(--amber);background:var(--amber-bg)}
.chip--red{color:var(--red);background:var(--red-bg)}
.chip--blue{color:var(--accent);background:var(--accent-bg)}
.made-up{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin:0 0 12px}
.made-up>span:last-child{flex:1 1 260px;min-width:0}
.added{color:var(--green)}.removed{color:var(--red)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.tabs{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--line);border-radius:8px;background:var(--inset)}
.tabs label{padding:4px 12px;border:1px solid transparent;border-radius:6px;font-size:13px;font-weight:600;color:var(--muted);cursor:pointer}
summary{cursor:pointer}
summary,.done,.pins-toggle{min-height:24px}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:6px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
thead th{color:var(--muted);font-size:12px}
tbody tr:last-child>*{border-bottom:0}
.num{text-align:right;white-space:nowrap}
.notes{padding-left:20px;display:grid;gap:4px}
footer{display:grid;gap:6px;font-size:12px;padding:0 2px;overflow-wrap:anywhere}
@media (max-width:600px){body{padding:8px}.card{padding:13px 14px}}
@media (pointer:coarse){.tabs,.choices{padding:0}.tabs label,.choices label{display:inline-flex;align-items:center}:is(.tabs,.choices) label,:is(.tools,.bar,.pin-list) button,.move,.show-size,.go,.done,.pins-toggle,summary{min-height:${LEAST_TOUCH}px}summary{align-content:center}}
@media (prefers-contrast:more){:root{--line:light-dark(#59636e,#9198a1)}}
`;

/**
 * Renders a complete artifact page.
 *
 * @param {PullRequest} pr The pull request.
 * @param {object} content
 * @param {string} content.kind What the page is, for example `Code tour`.
 * @param {string} content.heading Main heading.
 * @param {string} content.summary One or two sentences under it.
 * @param {string} [content.detail] More about it, which stands back.
 * @param {string[]} [content.chips] Short facts, as HTML.
 * @param {string} content.style CSS of this kind of page.
 * @param {string} content.body Its sections, as HTML.
 * @param {string[]} [content.notes] Limits a reader must know, as plain text.
 * @returns {string} HTML.
 */
export function renderPage(pr, { kind, heading, summary, detail, chips = [], style, body, notes = [] }) {
	const pullUrl = `https://github.com/${pr.repo}/pull/${pr.number}`;
	const compare = `https://github.com/${pr.repo}/compare/${pr.baseSha}...${pr.headSha}`;
	const range = `<a class="chip" href="${compare}">${escapeHtml(pr.baseRef)}@${shortSha(pr.baseSha)} → ${shortSha(pr.headSha)}</a>`;
	const origin = describeOrigin(pr, kind, {
		link: (text, url) => `<a href="${url}">${text}</a>`,
		text: escapeHtml,
	});
	const { icon, name } = brandOf(pr.look, pr.repo);
	const brand = `${icon ? `<img class="brand" src="${icon}" alt="">` : ''}${name ? `${escapeHtml(name)} · ` : ''}`;
	const limits = notes.map((note) => `<li>${inlineCode(note)}</li>`).join('');

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(`${kind}: ${heading}`)}</title>
<style>${STYLE}${style}${lookStyle(pr.look)}</style>
</head>
<body>
<main>
<header class="card">
<p class="kicker">${brand}${escapeHtml(kind)} · <a href="${pullUrl}">${escapeHtml(pr.repo)} #${pr.number}</a></p>
<h1>${inlineCode(heading)}</h1>
<p class="lede">${inlineCode(summary)}</p>${detail ? `\n<p class="lede muted">${inlineCode(detail)}</p>` : ''}
<div class="row chips">${range}${chips.join('')}</div>
</header>
${body}
${limits ? `<section class="card"><h2>What this does not show</h2><ul class="notes">${limits}</ul></section>` : ''}
<footer>${origin.map((text) => `<p>${text}</p>`).join('')}</footer>
</main>
</body>
</html>
`;
}
