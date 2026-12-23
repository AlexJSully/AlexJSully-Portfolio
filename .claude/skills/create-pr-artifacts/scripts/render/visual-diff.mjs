// Renders every visual state of a pull request on one page, each with its screenshots, the pins on what
// changed, and what the pages printed and requested.
import { describeStep, describeStored } from '../lib/browser/capture.mjs';
import { choosePins } from '../lib/browser/compare-images.mjs';
import { shortSha } from '../lib/core/short-sha.mjs';
import { kindOf } from '../lib/pull-request/applicability.mjs';
import { compareStyle, renderChoices, renderComparison, renderModes } from './compare.mjs';
import { escapeHtml, inlineCode, plural, renderPage } from './page.mjs';

/** Limits that keep a page with many requests readable. */
const MAX_LOG_ROWS = 25;
const MAX_FILES = 12;

/** A region covering more of the screen than this gets a pin without an outline. */
const MOST_OF_THE_SCREEN = 0.5;

/** The nearest a pin's centre comes to an edge, in percent, so that its number is not cut off. */
const PIN_MARGIN = 4;

const STYLE = `
.controls{justify-content:space-between;margin-bottom:12px}
.states{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:8px;margin:0 0 12px;padding:0;border:0}
.states label{position:relative;display:grid;gap:2px;align-content:start;padding:9px 12px;border:1px solid var(--line);border-radius:8px;background:var(--inset);font-weight:600;cursor:pointer}
.states label:hover{border-color:var(--muted)}
.states label:has(:checked){border-color:var(--accent);background:var(--accent-bg)}
.states label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.states span{font-size:12px;font-weight:400}
.pins-toggle{display:inline-flex;gap:6px;align-items:center;font-size:13px;cursor:pointer}
.state>p{max-width:75ch;margin-bottom:12px}
main:has([name=size][value=desktop]:checked) .size--mobile,main:has([name=size][value=mobile]:checked) .size--desktop{display:none}
.size--mobile .compare{max-width:420px;margin:auto}
main:has([name=mode][value=split]:checked) .size--mobile .compare{max-width:780px}
main:has(#pins:not(:checked)) .pins{display:none}
.region{position:absolute;border:2px dashed var(--accent);border-radius:6px}
.region[data-active=true]{border-style:solid;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 30%,transparent)}
.pin,.pin-list i{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:light-dark(#0969da,#1f6feb);color:#fff;font:700 11px/1 system-ui,sans-serif}
.pin{position:absolute;transform:translate(-50%,-50%);padding:0;border:2px solid #fff;cursor:pointer;pointer-events:auto;box-shadow:0 2px 6px rgb(0 0 0/.35)}
.pin:hover,.pin[data-active=true]{transform:translate(-50%,-50%) scale(1.2);z-index:1}
.pin-list{display:grid;gap:4px;margin:10px 0 0;padding:0;list-style:none}
.pin-list button{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;width:100%;padding:5px 9px;border:1px solid var(--line);border-radius:7px;background:var(--inset);color:var(--fg);font:inherit;font-size:13px;text-align:left;cursor:pointer}
.pin-list button:hover{border-color:var(--muted)}
.pin-list button[data-active=true]{border-color:var(--accent);background:var(--accent-bg)}
.pin-list i{flex:none;width:20px;height:20px}
.state details{margin-top:10px}
.state details>:not(summary){margin-top:8px}
.steps{padding-left:22px}
.files{display:flex;flex-wrap:wrap;gap:6px;padding:0;list-style:none}
.files li{max-width:100%;overflow-wrap:anywhere}
.added,.removed{flex:none}
`;

/** Highlights a pin, its outline, and its row together, or stops highlighting them. */
const SELECT_PIN = escapeHtml(
	"var id=this.dataset.pin,on=this.dataset.active!=='true';this.closest('.size').querySelectorAll('[data-pin]').forEach(function(e){e.dataset.active=on&&e.dataset.pin===id})",
);

/**
 * One size of a visual state.
 *
 * @typedef {object} CapturedView
 * @property {'desktop' | 'mobile'} size Which size.
 * @property {number} width Width in pixels.
 * @property {number} height Height in pixels.
 * @property {string} base Base screenshot as a data URI.
 * @property {string} head Head screenshot as a data URI.
 * @property {import('../lib/browser/compare-images.mjs').Region[]} regions What changed, largest first.
 * @property {string[]} names Name of the element in each pinned region.
 * @property {number} unstable Squares that also differ between two captures of base.
 * @property {Record<'base' | 'head', { log: import('../lib/browser/browser.mjs').PageLog, steps: { title: string, status: string, actual?: string }[], emails: number }>} sides
 *     What each commit's page did.
 */

/** @typedef {{ title: string, summary: string, steps: import('../lib/browser/capture.mjs').Step[], views: CapturedView[] }} CapturedState A state at every size. */

/** Renders the numbered pins of one size, and the list that explains them. */
function renderPins({ width, height, regions, names }) {
	const percent = (value, whole, margin = 0) =>
		Math.min(100 - margin, Math.max(margin, Math.round((value / whole) * 10_000) / 100));
	const pins = [];
	const rows = [];

	for (const [index, region] of choosePins(regions).pinned.entries()) {
		const number = index + 1;
		const isMost = (region.width * region.height) / (width * height) > MOST_OF_THE_SCREEN;
		// Without words of its own, the element around a region this large says nothing about it.
		const title = isMost && !names[index].includes('"') ? 'Most of the screen' : names[index];
		const x = percent(isMost ? region.x : region.x + region.width / 2, width, PIN_MARGIN);
		const y = percent(region.y, height, PIN_MARGIN);
		const control = `type="button" data-pin="${number}" data-active="false" onclick="${SELECT_PIN}"`;

		if (!isMost) {
			pins.push(
				`<span class="region" data-pin="${number}" style="left:${percent(region.x, width)}%;top:${percent(region.y, height)}%;width:${percent(region.width, width)}%;height:${percent(region.height, height)}%"></span>`,
			);
		}

		pins.push(
			`<button ${control} class="pin" style="left:${x}%;top:${y}%" title="${escapeHtml(title)}" aria-label="${escapeHtml(`Pin ${number}: ${title}`)}">${number}</button>`,
		);
		rows.push(
			`<li><button ${control}><i>${number}</i><code>${escapeHtml(title)}</code><span class="muted">${plural(region.pixels, 'changed pixel')} in ${region.width}×${region.height}</span></button></li>`,
		);
	}

	return { pins: pins.join(''), list: rows.length > 0 ? `<ol class="pin-list">${rows.join('')}</ol>` : '' };
}

/** Renders one size of a state. */
function renderView(pr, title, view) {
	const { pins, list } = renderPins(view);
	const label = `${title} on ${view.size}`;
	// A quick pull on the curtain would otherwise start dragging the image, which lets go of the curtain.
	const picture = (source, when) =>
		`<img draggable="false" src="${source}" width="${view.width}" height="${view.height}" alt="${escapeHtml(`${label}, ${when}`)}">`;
	const comparison = renderComparison({
		label,
		sides: {
			before: { name: `Before · ${shortSha(pr.baseSha)}`, picture: picture(view.base, 'before') },
			after: { name: `After · ${shortSha(pr.headSha)}`, picture: picture(view.head, 'after') },
		},
		pins,
	});

	return `<div class="size size--${view.size}">${comparison}${list || '<p class="muted">Nothing changed at this size.</p>'}</div>`;
}

/** Gathers what the pages printed and requested on both commits. */
function collectLogs(views) {
	const of = (side, kind) =>
		views.flatMap(({ size, sides }) => sides[side].log[kind].map((entry) => ({ side, size, ...entry })));
	const messages = [...of('base', 'console'), ...of('head', 'console')];
	const requests = [...of('base', 'requests'), ...of('head', 'requests')];
	const count = (list, side) => list.filter((entry) => entry.side === side).length;
	const errors = messages.filter(({ level }) => level === 'error');
	const failed = requests.filter(({ ok }) => !ok);

	return {
		messages,
		requests: [...failed, ...requests.filter(({ ok }) => ok)],
		errors: { base: count(errors, 'base'), head: count(errors, 'head') },
		failed: { base: count(failed, 'base'), head: count(failed, 'head') },
	};
}

/** Renders a table of log entries, shortened when it is long. */
function renderLogTable(caption, headings, rows) {
	if (rows.length === 0) {
		return `<p class="muted">${caption}: none.</p>`;
	}

	const cells = (row) => row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('');
	const rest = rows.length > MAX_LOG_ROWS ? `, first ${MAX_LOG_ROWS} of ${rows.length}` : '';

	return `<div class="scroll"><table><caption class="muted">${caption}${rest}</caption><thead><tr>${headings.map((heading) => `<th>${heading}</th>`).join('')}</tr></thead><tbody>${rows
		.slice(0, MAX_LOG_ROWS)
		.map((row) => `<tr>${cells(row)}</tr>`)
		.join('')}</tbody></table></div>`;
}

/** Renders one state with its evidence. Its title is visible only when no choice above it names the state. */
function renderState(pr, { title, summary, steps: followed, views }, number, isOnly) {
	const { messages, requests, errors, failed } = collectLogs(views);
	const steps = ['Open the page', ...followed.map(describeStep)];
	const stored = describeStored(followed);

	return `<div class="state state--${number}"><h2${isOnly ? '' : ' class="sr"'}>${escapeHtml(title)}</h2><p>${inlineCode(summary)}</p>${stored && `<p class="muted">${inlineCode(stored)}</p>`}${views.map((view) => renderView(pr, title, view)).join('')}
<details><summary>Steps to this state (${steps.length})</summary><ol class="steps">${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol></details>
<details><summary>Console and network: ${plural(errors.head, 'console error')} and ${plural(failed.head, 'failed request')} after, ${errors.base} and ${failed.base} before</summary>${renderLogTable(
		'Console errors and warnings',
		['Commit', 'Screen', 'Level', 'Message', 'Location'],
		messages.map(({ side, size, level, text, location }) => [side, size, level, text, location]),
	)}${renderLogTable(
		'Requests, failures first',
		['Commit', 'Screen', 'Method', 'Path', 'Status'],
		requests.map(({ side, size, method, path, status }) => [side, size, method, path, status || 'no answer']),
	)}</details></div>`;
}

/** Says what the pictures of one state leave out. */
function limitsOf({ title, views }) {
	const sides = views.flatMap((view) => Object.values(view.sides));
	const blocked = [...new Set(sides.flatMap(({ log }) => log.blocked))].sort();
	const emails = Math.max(...sides.map((side) => side.emails));
	const stuck = views.flatMap((view) => view.sides.base.steps).find(({ status }) => status === 'failed');
	const limits = [
		'Screenshots show one screen of the page at each size, not the whole page.',
		'Both commits get the same random numbers, so that random decoration looks the same.',
	];

	if (blocked.length > 0) {
		limits.push(`Requests to other hosts were blocked, so content from them is missing: ${blocked.join(', ')}.`);
	}

	if (emails > 0) {
		limits.push('Email addresses are covered with dots.');
	}

	if (stuck) {
		limits.push(
			`${title}: the base commit could not do \`${stuck.title}\`, so its screenshot shows the page before that step.`,
		);
	}

	for (const side of ['base', 'head']) {
		const error = views.map((view) => view.sides[side].status).find((status) => status >= 400);

		if (error) {
			limits.push(`${title}: the page answered with status ${error} on ${side}, and its screenshot shows that.`);
		}
	}

	for (const { size, regions, unstable } of views) {
		const { unpinned } = choosePins(regions);

		if (unpinned > 0) {
			limits.push(`${title}: ${plural(unpinned, 'smaller changed region')} on ${size} without a pin.`);
		}

		if (unstable > 0) {
			limits.push(
				`Parts of the ${size} page that change by themselves between two captures of base were ignored.`,
			);
		}
	}

	return limits;
}

/** Renders the choice between states, and the styles that show only the chosen one. */
function renderStateChoice(states) {
	if (states.length === 1) {
		return { choice: '', style: '' };
	}

	const labels = states.map(({ title, views }, index) => {
		const regions = views.reduce((sum, view) => sum + view.regions.length, 0);

		return `<label><input class="sr" type="radio" name="state" id="state-${index + 1}" autocomplete="off"${index === 0 ? ' checked' : ''}>${escapeHtml(title)}<span class="muted">${plural(regions, 'changed region')}</span></label>`;
	});
	const rules = states.map(
		(_, index) => `main:has(#state-${index + 1}:checked) .state:not(.state--${index + 1}){display:none}`,
	);

	return {
		choice: `<fieldset class="states"><legend class="sr">State to compare</legend>${labels.join('')}</fieldset>`,
		style: rules.join('\n'),
	};
}

/**
 * Renders the visual states of a pull request.
 *
 * @param {import('./page.mjs').PullRequest & { files: import('../lib/pull-request/github.mjs').ChangedFile[] }} pr The pull request.
 * @param {CapturedState[]} states The states, each with the same sizes.
 * @returns {string} HTML.
 */
export function renderVisualDiff(pr, states) {
	const views = states.flatMap((state) => state.views);
	const { errors, failed } = collectLogs(views);
	const regions = views.reduce((sum, view) => sum + view.regions.length, 0);
	const chip = (noun, { base, head }) => {
		const tone = head > base ? ' chip--red' : ' chip--green';

		return `<span class="chip${head === base ? '' : tone}">${plural(head, noun)}${head === base ? '' : `, ${base} before`}</span>`;
	};
	const { choice, style } = renderStateChoice(states);
	const sizes = Object.fromEntries(
		states[0].views.map(({ size, width, height }) => [
			size,
			`${size === 'mobile' ? 'Phone' : 'Desktop'} · ${width}×${height}`,
		]),
	);
	const files = pr.files.filter(({ path }) => ['ui', 'asset'].includes(kindOf(path)));
	const shown = files
		.slice(0, MAX_FILES)
		.map(
			({ path, additions, deletions }) =>
				`<li class="chip"><code>${escapeHtml(path)}</code><span class="added">+${additions}</span><span class="removed">-${deletions}</span></li>`,
		);
	const fileList =
		files.length > 0
			? `<section class="card"><h2>${plural(files.length, 'changed interface file')}</h2><ul class="files">${shown.join('')}${files.length > MAX_FILES ? `<li class="chip">${files.length - MAX_FILES} more</li>` : ''}</ul></section>`
			: '';

	return renderPage(pr, {
		kind: 'Visual diff',
		heading: pr.title,
		summary: `${plural(states.length, 'state')} of the interface, before and after this pull request.`,
		chips: [
			`<span class="chip chip--blue">${plural(regions, 'changed region')}</span>`,
			chip('console error', errors),
			chip('failed request', failed),
		],
		style: compareStyle() + STYLE + style,
		body: `<section class="card">${choice}<div class="row controls"><div class="row">${renderModes()}${renderChoices('size', 'Screen size', sizes)}</div><label class="pins-toggle"><input type="checkbox" id="pins" autocomplete="off" checked>Show pins</label></div>${states.map((state, index) => renderState(pr, state, index + 1, states.length === 1)).join('')}</section>${fileList}`,
		notes: [...new Set(states.flatMap(limitsOf))],
	});
}
