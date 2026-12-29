// The shell every HTML artifact shares: GitHub's light and dark colours, the heading, the sources, the glossary, and how
// the page was made. GitHub shows a page in a frame without scripts or network, so controls are CSS or inline handlers.
import { POLICY } from '../lib/core/guard.mjs';
import { shortSha } from '../lib/core/short-sha.mjs';
import { DIAGRAM_STYLE } from './diagram.mjs';
import { GLOSSARY_BUTTON, GLOSSARY_STYLE, allTerms, markTerms, openGlossary, renderGlossary } from './glossary.mjs';
import { LEAST_TOUCH, escapeHtml, handler, inlineCode } from './html.mjs';
import { LINK_STYLE, askBeforeLeaving, renderLeave, renderLink, siteStyle } from './link.mjs';
import { brandOf, lookStyle } from './look.mjs';
import { METHODS, METHODS_STYLE, renderMethodsSection } from './methods.mjs';
import { SKILL_SOURCES } from './skill-terms.mjs';
import {
	PREVIEW,
	SOURCE_STYLE,
	closeSource,
	dropSource,
	followSource,
	leaveSource,
	numberSources,
	showSource,
} from './sources.mjs';
import { VIEWER_STYLE } from './viewer.mjs';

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
 * @property {{ host: string, icon: string } | null} [site] The project's own site, with its icon as a `data:` address.
 * @property {string} [versions] The programs that ran, with their versions.
 * @property {Record<string, import('./sources.mjs').Source>} [sources] What the statements name as their sources.
 * @property {import('./glossary.mjs').Term[]} [terms] The terms that the data explains.
 * @property {{ by: string, isFresh: boolean, statements: number, sources: number }} [audit] Who compared how many statements
 *     with how many sources, and whether without having seen how the page was written. A page without it is a draft.
 */

/** What runs when a reader points at something, selects it or presses a key. */
const EVENTS = [
	['onpointerover', showSource],
	['onpointerout', leaveSource],
	['onpointerdown', dropSource],
	['onclick', openGlossary, followSource, askBeforeLeaving],
	['onauxclick', askBeforeLeaving],
	['onkeydown', closeSource],
];

/** Places in a page that are filled once the rest of it is known. */
const SLOT = { sources: '<!--sources-->', glossary: '<!--glossary-->' };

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
.muted{color:var(--muted)}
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
@media (max-width:600px){body{padding:8px}.card{padding:13px 14px}}
@media (pointer:coarse){.tabs,.choices{padding:0}.tabs label,.choices label{display:inline-flex;align-items:center}:is(.tabs,.choices) label,:is(.tools,.bar,.pin-list) button,.move,.show-size,.go,.done,.pins-toggle,summary{min-height:${LEAST_TOUCH}px}summary{align-content:center}}
@media (prefers-contrast:more){:root{--line:light-dark(#59636e,#9198a1)}}
@media (forced-colors:active){:root{--faded:.6}:where([aria-current],[aria-pressed=true],label:has([type=radio]:checked)){outline:2px solid Highlight;outline-offset:-2px}}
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
 * @param {import('./methods.mjs').Making} content.making How its content came to be.
 * @returns {string} HTML.
 */
export function renderPage(pr, { kind, heading, summary, detail, chips = [], style, body, notes = [], making }) {
	const pullUrl = `https://github.com/${pr.repo}/pull/${pr.number}`;
	const compare = `https://github.com/${pr.repo}/compare/${pr.baseSha}...${pr.headSha}`;
	const range = `${escapeHtml(pr.baseRef)}@${shortSha(pr.baseSha)} → ${shortSha(pr.headSha)}`;
	const { icon, name } = brandOf(pr.look, pr.repo);
	const brand = `${icon ? `<img class="brand" src="${icon}" alt="">` : ''}${name ? `${escapeHtml(name)} · ` : ''}`;
	const limits = notes.map((note) => `<li>${inlineCode(note)}</li>`).join('');
	const facts = [
		...(pr.audit ? [] : ['<span class="chip chip--red">Draft, not checked yet</span>']),
		renderLink(pr, compare, range, 'chip'),
		...chips,
		...(making.madeUp?.length > 0 ? [`<a class="chip chip--amber" href="#${METHODS}">Holds made-up data</a>`] : []),
	];
	const { html: main, used } = markTerms(
		`<main>
<header class="card">
<p class="kicker">${brand}${escapeHtml(kind)} · ${renderLink(pr, pullUrl, `${escapeHtml(pr.repo)} #${pr.number}`)}</p>
<h1>${inlineCode(heading)}</h1>
<p class="lede">${inlineCode(summary)}</p>${detail ? `\n<p class="lede muted">${inlineCode(detail)}</p>` : ''}
<div class="row chips">${facts.join('')}${SLOT.glossary}</div>
</header>
${body}
${limits ? `<section class="card"><h2>What this does not show</h2><ul class="notes">${limits}</ul></section>` : ''}
${renderMethodsSection(pr, kind, making, SLOT.sources)}
</main>`,
		allTerms(pr.terms),
	);
	const sources = { ...SKILL_SOURCES, ...pr.sources };
	const { html, list } = numberSources(pr, `${main}\n${renderGlossary(pr, used, sources)}`, sources);
	// A page that has diagrams of its own brings these styles, and what it adds to them comes after.
	const shared = used.some(({ diagram }) => diagram)
		? [VIEWER_STYLE, DIAGRAM_STYLE].filter((each) => !style.includes(each)).join('')
		: '';
	const events = EVENTS.map(([event, ...functions]) => ` ${event}="${handler(...functions)}"`).join('');

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(`${kind}: ${heading}`)}</title>
<style>${STYLE}${LINK_STYLE}${SOURCE_STYLE}${METHODS_STYLE}${shared}${used.length > 0 ? GLOSSARY_STYLE : ''}${style}${lookStyle(pr.look)}${siteStyle(pr.site)}</style>
</head>
<body${events}>
${html.replace(SLOT.sources, () => list).replace(SLOT.glossary, () => (used.length > 0 ? GLOSSARY_BUTTON : ''))}
${PREVIEW}
${renderLeave(pr.repo)}
</body>
</html>
`;
}
