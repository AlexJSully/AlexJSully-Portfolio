// Renders the code tour: what to verify, how the change flows, and ordered stops that show the code.
import { quoteNames } from '../lib/pull-request/code-names.mjs';
import { renderChip } from './colours/chip.mjs';
import { DIAGRAM_STYLE, renderDiagram } from './diagram/diagram.mjs';
import { renderShapes } from './diagram/shapes.mjs';
import { readBoth } from './page/methods.mjs';
import { renderPage } from './page/page.mjs';
import { renderFold, renderSection } from './parts/section.mjs';
import { BAR_HEIGHT, VIEWER_STYLE, renderViewer } from './parts/viewer.mjs';
import { dedent, holdCode } from './text/code.mjs';
import { escapeHtml, fileUrl, inlineCode, plural } from './text/html.mjs';
import { renderLink } from './text/link.mjs';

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
.go{font:inherit;font-size:13px;font-weight:600;color:var(--accent);background:var(--card);border:1px solid var(--edge);border-radius:6px;padding:2px 9px;cursor:pointer}
.go:hover{border-color:var(--accent);background:var(--accent-bg)}
.go:active{background:var(--accent-bg)}
.stops{display:grid;gap:10px}
.stop-end{justify-content:space-between}
.stop{border:1px solid var(--line);border-radius:10px;overflow:hidden;scroll-margin-top:${BAR_HEIGHT + 10}px}
.stop>summary{width:auto;gap:10px;padding:10px 14px;border-radius:0;background:var(--inset)}
.stop>summary::before{color:var(--muted)}
.stop>summary h3{flex:1}
.stop .step{font-variant-numeric:tabular-nums;color:var(--muted);font-weight:600}
.stop:has(input:checked) .step::after{content:" \\2713";color:var(--better)}
.stop-body{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:12px 14px;border-top:1px solid var(--line)}
.code{margin:0;overflow-x:auto;border:1px solid var(--line);border-radius:6px;font-size:13px;line-height:1.55;padding:6px 0}
.code code{display:block;width:max-content;min-width:100%;font-size:1em;overflow-wrap:normal}
.code code>span{display:block;padding:0 12px 0 0;border-left:3px solid transparent}
.code code>span::before{content:attr(data-line);display:inline-block;width:5ch;margin-right:10px;padding-right:4px;text-align:right;color:var(--muted);user-select:none}
.code .changed{background:var(--new-bg);border-left-color:var(--new)}
.code--base .changed{background:var(--removed-bg);border-left-color:var(--removed)}
@media (forced-colors:active){.code code>span{border-left-color:Canvas}.code code>.changed{border-left-color:Highlight}}
.done{position:relative;display:inline-flex;gap:6px;align-items:center;justify-self:start;font-size:13px;cursor:pointer}
.others{columns:2 320px;padding-left:20px;margin-top:8px;font-size:13px}
`;

/** What the button at the end of a stop says. */
const NEXT = 'Next stop';

/** Renders a button that opens a stop, brings it into view, and moves the keyboard focus there. */
function goButton(number, text = `Stop ${number}`) {
	const names = { [number]: `Go to stop ${number}`, [NEXT]: `${NEXT}, ${number}` };

	return `<button type="button" class="go" aria-label="${names[text] ?? text}" data-go="stop-${number}">${text}</button>`;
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

/** Renders one stop. */
function renderStop(pr, stop, index, count) {
	const number = index + 1;
	const sha = stop.side === 'base' ? pr.baseSha : pr.headSha;
	const url = fileUrl(pr.repo, sha, stop.file, stop.lines);
	const lines = dedent(stop.excerpt.rows.map(({ text }) => text));
	const code = stop.excerpt.rows.map(
		({ number: line, changed }, row) =>
			`<span${changed ? ' class="changed"' : ''} data-line="${line}">${holdCode({ path: stop.file, side: stop.side, line }, escapeHtml(lines[row])) || ' '}</span>`,
	);
	const where = `${stop.file}:${stop.lines[0]}-${stop.lines[1]}`;
	const hidden = stop.excerpt.hidden;
	const shown = stop.excerpt.rows.map(({ text }) => text).join('\n');

	return `<details class="stop" id="stop-${number}" open><summary><span class="step">${number}</span><h3>${inlineCode(quoteNames(stop.title, shown))}</h3></summary><div class="stop-body"><p>${inlineCode(quoteNames(stop.note, shown))}</p><p>${renderLink(pr, url, `<code translate="no">${escapeHtml(where)}</code>`)}${stop.side === 'base' ? ` ${renderChip('removed', 'Code this PR removes')}` : ''}</p><pre class="code code--${stop.side}" tabindex="0" role="region" aria-label="${escapeHtml(where)}"><code translate="no">${code.join('')}</code></pre>${hidden > 0 ? `<p class="muted">${renderLink(pr, url, `${plural(hidden, 'more line')} on GitHub`)}</p>` : ''}<div class="row stop-end"><label class="done"><input type="checkbox" id="done-${number}">Reviewed<span class="sr">, stop ${number}</span></label>${number < count ? goButton(number + 1, NEXT) : ''}</div></div></details>`;
}

/**
 * Renders the code tour.
 *
 * @param {import('./page/page.mjs').PullRequest} pr The pull request.
 * @param {object} tour
 * @param {string} tour.summary What the change does.
 * @param {{ title: string, detail: string, stops: number[] }[]} tour.verify What a reviewer checks, with the stops that show it.
 * @param {{ title: string, nodes: import('./diagram/diagram.mjs').DiagramNode[], edges: import('./diagram/diagram.mjs').DiagramEdge[] } | null} tour.flow The flow diagram.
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
		checks.length > 0 ? renderSection('What to check', `<ul class="verify">${checks.join('')}</ul>`) : '',
		flow
			? renderSection(
					inlineCode(flow.title),
					`${renderDiagram(flow, { id: 'flow', title: flow.title })}${renderShapes(flow.nodes)}`,
				)
			: '',
		renderSection(
			'Stops',
			renderViewer(
				`${stops.map((_, index) => goButton(index + 1, index + 1)).join('')}<span class="end">${renderChip('fact', '<span class="progress"></span>')}</span><button type="button" class="go" onclick="${OPEN_ALL}">Open or close all stops</button>`,
				`<div class="stops">${stops.map((stop, index) => renderStop(pr, stop, index, stops.length)).join('')}</div>`,
			),
		),
		rest.length > 0
			? renderSection(
					'Not on the tour',
					renderFold(plural(rest.length, 'changed file'), `<ul class="others">${rest.join('')}</ul>`),
				)
			: '',
	];

	return renderPage(pr, {
		kind: 'Code tour',
		heading: pr.title,
		summary,
		chips: [
			renderChip('fact', plural(stops.length, 'stop')),
			renderChip('fact', `${covered} of ${plural(reviewable.length, 'file')} on the tour`),
		],
		style: DIAGRAM_STYLE + VIEWER_STYLE + STYLE + progressStyle(stops.length),
		body: sections.join('\n'),
		making: readBoth(pr, 'Nothing was run. Scripts copied the code at each stop from its commit at GitHub.'),
	});
}
