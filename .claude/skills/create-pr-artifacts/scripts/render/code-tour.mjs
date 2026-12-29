// Renders the code tour: what to verify, how the change flows, and ordered stops that show the code.
import { quoteNames } from '../lib/pull-request/code-names.mjs';
import { DIAGRAM_STYLE, renderDiagram } from './diagram.mjs';
import { renderShapes } from './diagram/shapes.mjs';
import { escapeHtml, fileUrl, inlineCode, plural } from './html.mjs';
import { renderLink } from './link.mjs';
import { readBoth } from './methods.mjs';
import { renderPage } from './page.mjs';
import { BAR_HEIGHT, VIEWER_STYLE, renderViewer } from './viewer.mjs';

/**
 * One stop of the tour.
 *
 * @typedef {object} Stop
 * @property {string} title What to look at.
 * @property {string} file Path of the file.
 * @property {'base' | 'head'} side Commit the lines are from.
 * @property {[number, number]} lines First and last line.
 * @property {string} note Why it matters.
 * @property {import('../lib/pull-request/excerpts.mjs').Excerpt} excerpt The code.
 */

const STYLE = `
.verify{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:10px;padding:0;list-style:none}
.verify li{border:1px solid var(--line);border-radius:8px;padding:12px 14px;display:grid;gap:6px;align-content:start}
.go{font:inherit;font-size:12px;font-weight:600;color:var(--accent);background:var(--card);border:1px solid var(--line);border-radius:6px;padding:2px 9px;cursor:pointer}
.go:hover{border-color:var(--accent)}
.stops{display:grid;gap:10px}
.stops-head{justify-content:space-between;margin-bottom:10px}
.stops-head h2{margin:0}
.stop-end{justify-content:space-between}
.flow>summary~*{margin-top:12px}
.stop{border:1px solid var(--line);border-radius:10px;overflow:hidden;scroll-margin-top:${BAR_HEIGHT + 10}px}
.stop>summary{display:flex;align-items:center;gap:10px;padding:10px 14px;background:var(--inset);list-style:none}
.stop>summary::-webkit-details-marker{display:none}
.stop>summary::before{content:"\\203a";font-size:18px;line-height:1;color:var(--muted)}
.stop[open]>summary::before{transform:rotate(90deg)}
.stop>summary h3{flex:1}
.stop .step{font-variant-numeric:tabular-nums;color:var(--muted);font-weight:600}
.stop:has(input:checked) .step::after{content:" \\2713";color:var(--green)}
.stop-body{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:12px 14px;border-top:1px solid var(--line)}
.code{margin:0;overflow-x:auto;border:1px solid var(--line);border-radius:6px;font-size:12.5px;line-height:1.55;padding:6px 0}
.code code{display:block;width:max-content;min-width:100%;font-size:1em;overflow-wrap:normal}
.code span{display:block;padding:0 12px 0 0;border-left:3px solid transparent}
.code span::before{content:attr(data-line);display:inline-block;width:5ch;margin-right:10px;padding-right:4px;text-align:right;color:var(--muted);user-select:none}
.code .changed{background:var(--green-bg);border-left-color:var(--green)}
.code--base .changed{background:var(--red-bg);border-left-color:var(--red)}
.done{display:inline-flex;gap:6px;align-items:center;justify-self:start;font-size:13px;cursor:pointer}
.others{columns:2 320px;padding-left:20px;margin-top:8px;font-size:13px}
@media print{.stop::details-content{content-visibility:visible}}
`;

/** Opens a stop, brings it into view, and moves the keyboard focus there. A link to a fragment may lead out of GitHub's frame, so this is a button. */
function goButton(number, text = `Stop ${number}`) {
	const handler = `var d=document.getElementById('stop-${number}');d.open=true;d.scrollIntoView({block:'start'});d.querySelector('summary').focus({preventScroll:true})`;

	return `<button type="button" class="go" aria-label="${number === text ? `Go to stop ${number}` : text}" onclick="${escapeHtml(handler)}">${text}</button>`;
}

/** Opens every stop, or closes all of them when none is closed. */
const OPEN_ALL = escapeHtml(
	"var s=Array.from(document.querySelectorAll('.stop')),o=s.some(function(d){return !d.open});s.forEach(function(d){d.open=o})",
);

/** Shows how many stops are marked as reviewed. The count is CSS, because GitHub runs no scripts. */
function progressStyle(count) {
	const numbers = Array.from({ length: count }, (_, index) => index + 1);
	const flags = numbers.map((number) => `main:has(#done-${number}:checked){--done-${number}:1}`);
	const sum = numbers.map((number) => `var(--done-${number},0)`).join(' + ');

	return `${flags.join('\n')}\n.progress::before{counter-reset:done calc(${sum});content:counter(done) " of ${count} reviewed"}`;
}

/** Turns leading tabs into spaces, because a tab's width depends on the line number before it. */
function indent(text) {
	return text.replace(/^\t+/, (tabs) => ' '.repeat(4 * tabs.length));
}

/** Renders one stop. The first one is open. */
function renderStop(pr, stop, index, count) {
	const number = index + 1;
	const sha = stop.side === 'base' ? pr.baseSha : pr.headSha;
	const url = fileUrl(pr.repo, sha, stop.file, stop.lines);
	const code = stop.excerpt.rows.map(
		({ number: line, text, changed }) =>
			`<span${changed ? ' class="changed"' : ''} data-line="${line}">${escapeHtml(indent(text)) || ' '}</span>`,
	);
	const where = `${stop.file}:${stop.lines[0]}-${stop.lines[1]}`;
	const hidden = stop.excerpt.hidden;
	const shown = stop.excerpt.rows.map(({ text }) => text).join('\n');

	return `<details class="stop" id="stop-${number}"${index === 0 ? ' open' : ''}><summary><span class="step">${number}</span><h3>${inlineCode(quoteNames(stop.title, shown))}</h3></summary><div class="stop-body"><p>${inlineCode(quoteNames(stop.note, shown))}</p><p>${renderLink(pr, url, `<code translate="no">${escapeHtml(where)}</code>`)}${stop.side === 'base' ? ' <span class="chip chip--red">Code this PR removes</span>' : ''}</p><pre class="code code--${stop.side}" tabindex="0" role="region" aria-label="${escapeHtml(where)}"><code translate="no">${code.join('')}</code></pre>${hidden > 0 ? `<p class="muted">${renderLink(pr, url, `${plural(hidden, 'more line')} on GitHub`)}</p>` : ''}<div class="row stop-end"><label class="done"><input type="checkbox" id="done-${number}">Reviewed</label>${number < count ? goButton(number + 1, 'Next stop') : ''}</div></div></details>`;
}

/**
 * Renders the code tour.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {object} tour
 * @param {string} tour.summary What the change does.
 * @param {{ title: string, detail: string, stops: number[] }[]} tour.verify What a reviewer checks, with the stops that show it.
 * @param {{ title: string, nodes: import('./diagram.mjs').DiagramNode[], edges: import('./diagram.mjs').DiagramEdge[] } | null} tour.flow The flow diagram.
 * @param {Stop[]} tour.stops The stops, in order.
 * @param {{ path: string, additions: number, deletions: number, status: string }[]} reviewable Every changed file a person reviews.
 * @returns {string} HTML.
 */
export function renderCodeTour(pr, { summary, verify, flow, stops }, reviewable) {
	const visited = new Set(stops.map(({ file }) => file));
	const others = reviewable.filter(({ path }) => !visited.has(path));
	const covered = reviewable.length - others.length;
	const checks = verify.map(
		({ title, detail, stops: numbers }) =>
			`<li><h3>${inlineCode(title)}</h3><p>${inlineCode(detail)}</p><p class="row">${numbers.map((number) => goButton(number)).join('')}</p></li>`,
	);
	const rest = others.map(({ path, additions, deletions, status }) => {
		const url = fileUrl(pr.repo, status === 'removed' ? pr.baseSha : pr.headSha, path);

		return `<li>${renderLink(pr, url, `<code translate="no">${escapeHtml(path)}</code>`)} <span class="added">+${additions}</span> <span class="removed">−${deletions}</span></li>`;
	});
	const sections = [
		checks.length > 0
			? `<section class="card"><h2>What to check</h2><ul class="verify">${checks.join('')}</ul></section>`
			: '',
		flow
			? `<section class="card"><details class="flow"><summary>Diagram: ${inlineCode(flow.title)}</summary>${renderDiagram(flow, { id: 'flow', title: flow.title })}${renderShapes(flow.nodes)}</details></section>`
			: '',
		`<section class="card"><div class="row stops-head"><h2>Stops</h2><button type="button" class="go" onclick="${OPEN_ALL}">Open or close all</button></div>${renderViewer(
			`${stops.map((_, index) => goButton(index + 1, index + 1)).join('')}<span class="chip progress end"></span>`,
			`<div class="stops">${stops.map((stop, index) => renderStop(pr, stop, index, stops.length)).join('')}</div>`,
		)}</section>`,
		rest.length > 0
			? `<section class="card"><details><summary>${plural(rest.length, 'changed file')} not on the tour</summary><ul class="others">${rest.join('')}</ul></details></section>`
			: '',
	];

	return renderPage(pr, {
		kind: 'Code tour',
		heading: `Read this change in ${plural(stops.length, 'stop')}`,
		summary,
		chips: [`<span class="chip">${covered} of ${plural(reviewable.length, 'file')} on the tour</span>`],
		style: DIAGRAM_STYLE + VIEWER_STYLE + STYLE + progressStyle(stops.length),
		body: sections.join('\n'),
		making: readBoth(pr, 'Nothing was run. Scripts copied the code at each stop from its commit at GitHub.'),
	});
}
