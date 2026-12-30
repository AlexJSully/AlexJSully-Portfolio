// The shell every HTML artifact shares: GitHub's light and dark colours, the heading, the sources, the glossary, and how
// the page was made. GitHub writes a page into the body of a frame without network, where no script runs and the attributes
// of `<html>` and `<body>` are lost, so controls are CSS or inline handlers, and those of the whole page are on `#page`.
import { withoutBackticks } from '../../lib/core/text/code-span.mjs';
import { POLICY } from '../../lib/core/text/guard.mjs';
import { shortSha } from '../../lib/core/text/short-sha.mjs';
import { CHIP_STYLE, renderChip } from '../colours/chip.mjs';
import { brandOf, lookStyle } from '../colours/look.mjs';
import { STANDARD_PROPERTIES } from '../colours/palette.mjs';
import { DIAGRAM_STYLE } from '../diagram/diagram.mjs';
import {
	GLOSSARY_BUTTON,
	GLOSSARY_STYLE,
	allTerms,
	markTerms,
	openGlossary,
	renderGlossary,
} from '../glossary/glossary.mjs';
import { SKILL_SOURCES } from '../glossary/skill-terms.mjs';
import { FOLD_BUTTONS, SECTION_STYLE, foldAll, renderSection } from '../parts/section.mjs';
import { PREVIEW, TIP_STYLE, closeTip, dropTip, followTip, leaveTip, showTip, tapTip } from '../parts/tip.mjs';
import { VIEWER_STYLE } from '../parts/viewer.mjs';
import { CODE_STYLE, colourCode } from '../text/code.mjs';
import { LEAST_TOUCH, escapeHtml, handler, inlineCode } from '../text/html.mjs';
import { linkKnown } from '../text/known-links.mjs';
import { LINK_STYLE, askBeforeLeaving, renderLeave, renderLink, siteStyle } from '../text/link.mjs';
import { METHODS, METHODS_STYLE, renderMethodsSection } from './methods.mjs';
import { ORIGIN_STYLE, renderAbout, renderKind } from './origin.mjs';
import { SOURCE_STYLE, followLink, numberSources } from './sources.mjs';
import { renderThirdParty } from './third-party.mjs';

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
 * @property {import('../../lib/project/find-look.mjs').Look | null} [look] Look of the project that the page is about, over the
 *     standard one.
 * @property {{ host: string, icon: string } | null} [site] The project's own site, with its icon as a `data:` address.
 * @property {string} [versions] The programs that ran, with their versions.
 * @property {Record<string, import('./sources.mjs').Source>} [sources] What the statements name as their sources.
 * @property {import('../glossary/glossary.mjs').Term[]} [terms] The terms that the data explains.
 * @property {{ by: string, isFresh: boolean, statements: number, sources: number }} [audit] Who compared how many statements
 *     with how many sources, and whether without having seen how the page was written. A page without it is a draft.
 * @property {Record<string, string>} [syntax] The coloured words of the code on it, as `colourCode` takes them.
 * @property {import('../text/code.mjs').Wanted[]} [wanted] Takes the code on it that could have colours.
 * @property {string} [chosen] Why this kind of page was made for the change, or `asked` when the user asked for it.
 * @property {{ path: string, status: string }[]} [files] The files that it changes.
 */

/** What runs when a reader points at something, selects it, presses a key or scrolls. */
const EVENTS = [
	['onpointerover', showTip],
	['onpointerout', leaveTip],
	['onpointerdown', dropTip],
	['onclick', openGlossary, tapTip, followLink, foldAll, askBeforeLeaving],
	['onauxclick', askBeforeLeaving],
	['onkeydown', closeTip],
	['onscroll', followTip],
];

/** Places in a page that are filled once the rest of it is known. */
const SLOT = { sources: '<!--sources-->', glossary: '<!--glossary-->', thirdParty: '<!--third-party-->' };

const STYLE = `
:root{color-scheme:light dark;accent-color:var(--accent);
	${STANDARD_PROPERTIES}}
*{box-sizing:border-box}
body{margin:0;padding:14px;background:var(--page);color:var(--fg);font:14px/1.5 system-ui,sans-serif}
a{color:var(--accent);text-underline-offset:.15em}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
h1,h2,h3,p,ul,ol,figure{margin:0}
:where([id]){scroll-margin-top:14px}
:where(a,button,label,summary){touch-action:manipulation}
code,pre{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:max(13px,.9em)}
code{overflow-wrap:anywhere}
small{font-size:13px}
main{max-width:1080px;margin:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px;min-width:0}
.kicker{color:var(--muted);font-size:13px;font-weight:600}
h1{margin:2px 0 6px;font-size:clamp(21px,4vw,28px);line-height:1.2;letter-spacing:-.02em}
h2{font-size:16px;margin-bottom:10px}
h3{font-size:14px}
.muted{color:var(--muted)}
.row{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}
.chips{margin-top:12px;gap:8px 14px}
.head{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between;margin-bottom:8px}
.synthetic{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin:0 0 12px}
.synthetic>span:last-child{flex:1 1 260px;min-width:0}
.added{color:var(--new)}.removed{color:var(--removed)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.tabs{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--edge);border-radius:8px;background:var(--inset)}
.tabs label{padding:4px 12px;border:1px solid transparent;border-radius:6px;font-size:13px;font-weight:600;color:var(--muted);cursor:pointer}
.tabs label:hover{border-color:var(--edge);color:var(--fg)}
.tabs label:active{background:var(--accent-bg)}
.done,.pins-toggle{min-height:24px}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:6px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
thead th{color:var(--muted);font-size:13px}
tbody tr:last-child>*{border-bottom:0}
.num{text-align:right;white-space:nowrap}
.notes{padding-left:20px;display:grid;gap:4px}
@media (max-width:600px){body{padding:8px}.card{padding:13px 14px}}
@media (pointer:coarse){.tabs,.choices{padding:0}.tabs label,.choices label{display:inline-flex;align-items:center}:is(.tabs,.choices) label,:is(.tools,.bar,.pin-list) button,.move,.show-size,.go,.done,.pins-toggle,summary{min-height:${LEAST_TOUCH}px}}
@media print{.head .row{display:none}}
@media (prefers-contrast:more){:root{--line:var(--muted);--edge:var(--muted)}}
@media (forced-colors:active){:where([aria-current],[aria-pressed=true],label:has([type=radio]:checked)){outline:2px solid Highlight;outline-offset:-2px}}
${CHIP_STYLE}${CODE_STYLE}${SECTION_STYLE}${TIP_STYLE}`;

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
		...(pr.audit ? [] : [renderChip('attention', 'Draft, not checked yet')]),
		renderLink(pr, compare, range),
		...chips,
		...(making.synthetic?.length > 0
			? [
					`<span class="row">${renderChip('made', 'Synthetic data')}${renderLink(pr, `#${METHODS}`, 'Which data is synthetic')}</span>`,
				]
			: []),
	];
	const { html: main, used } = markTerms(
		`<main>
<header class="card">
<div class="head"><div class="kicker">${brand}${renderKind(kind)} · ${renderLink(pr, pullUrl, `${escapeHtml(pr.repo)} #${pr.number}`)}</div><div class="row">${SLOT.glossary}${FOLD_BUTTONS}</div></div>
${renderAbout(kind, pr.chosen)}
<h1>${inlineCode(heading)}</h1>
<p>${inlineCode(summary)}</p>${detail ? `\n<p class="muted">${inlineCode(detail)}</p>` : ''}
<div class="row chips">${facts.join('')}</div>
</header>
${body}
${limits ? renderSection('What this does not show', `<ul class="notes">${limits}</ul>`) : ''}
${renderMethodsSection(pr, kind, making, SLOT)}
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
<title>${escapeHtml(`${kind}: ${withoutBackticks(heading)}`)}</title>
<style>${STYLE}${LINK_STYLE}${SOURCE_STYLE}${METHODS_STYLE}${ORIGIN_STYLE}${shared}${used.length > 0 ? GLOSSARY_STYLE : ''}${style}${lookStyle(pr.look)}${siteStyle(pr.site)}</style>
</head>
<body>
<div id="page" lang="en"${events}>
${colourCode(
	linkKnown(
		pr,
		html.replace(SLOT.sources, () => list),
	),
	pr.syntax,
	pr.wanted,
)
	.replace(SLOT.glossary, () => (used.length > 0 ? GLOSSARY_BUTTON : ''))
	.replace(SLOT.thirdParty, () => renderThirdParty(pr, html, kind))}
${PREVIEW}
${renderLeave(pr.repo)}
</div>
</body>
</html>
`;
}
