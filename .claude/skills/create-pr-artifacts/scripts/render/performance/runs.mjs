// Draws figures that were measured repeatedly on both commits: one dot for each run, beside what they come to.
import { median } from '../../lib/measure/series.mjs';
import { escapeHtml, inlineCode } from '../page.mjs';
import { FORMATS, formatRange, isClear, isUnchanged, renderRunsBadge, toneOfRuns } from './figures.mjs';
import { TIMELINE_STYLE, renderTimeline } from './timeline.mjs';

/** Styles of the repeated runs. */
export const RUNS_STYLE = `
.figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:18px 36px}
.figure--long{grid-column:1/-1}
.figure h3{font-size:14px}
.figure .row{justify-content:space-between;margin-bottom:4px}
.runs{display:grid;grid-template-columns:max-content minmax(0,1fr) minmax(74px,max-content);gap:2px 12px;align-items:center;font-size:13px;font-variant-numeric:tabular-nums}
.runs strong{font-size:16px}
.track{position:relative;height:20px;margin:0 6px;background:linear-gradient(var(--line),var(--line)) center/100% 1px no-repeat}
.track i{position:absolute;top:5px;width:10px;height:10px;margin-left:-5px;border-radius:50%;opacity:.65;left:var(--x);background:var(--side)}
.track b{position:absolute;top:0;width:2px;height:20px;margin-left:-1px;left:var(--x);background:var(--fg)}
.fold{margin-top:14px}
.fold .figures{margin-top:12px}
@media (forced-colors:active){.track,.track i,.track b{forced-color-adjust:none}}
${TIMELINE_STYLE}`;

/** Draws every run of one figure as a dot on one scale, with a line at each median, and says how they compare. */
function renderFigure(series) {
	const { group, name, unit, base, head, trace } = series;
	const format = FORMATS[unit];
	// The middle of runs that support no difference would read as one.
	const say =
		isClear(series) || isUnchanged(series)
			? (values) => format(median(values))
			: (values) => formatRange(values, format);
	const largest = Math.max(...base, ...head) || 1;
	const at = (value) => `--x:${((value / largest) * 100).toFixed(1)}%`;
	const row = (label, colour, values) => {
		const dots = values.map((value) => `<i style="${at(value)}" title="${format(value)}"></i>`);

		return `<span>${label}</span><div class="track" style="--side:var(${colour})">${dots.join('')}<b style="${at(median(values))}"></b></div>`;
	};
	const label = `${group}, ${name}: before ${say(base)}, after ${say(head)}`;

	return `<div class="figure tone--${toneOfRuns(series)}${trace ? ' figure--long' : ''}"><div class="row"><h3>${inlineCode(name)}</h3>${renderRunsBadge(series)}</div><div class="runs" role="img" aria-label="${escapeHtml(label)}">${row('Before', '--before', base)}<span>${say(base)}</span>${row('After', '--tone', head)}<strong>${say(head)}</strong></div>${renderTimeline(series)}</div>`;
}

/**
 * Renders the figures of one measurement as a card. Those of a whole program, of which others are a part, are folded.
 *
 * @param {string} group What was measured, with code in backticks.
 * @param {import('../../lib/measure/series.mjs').Series[]} list Its figures.
 * @returns {string} HTML.
 */
export function renderFigures(group, list) {
	const { main = [], around = [] } = Object.groupBy(list, (series) => (series.around ? 'around' : 'main'));
	const draw = (series) => `<div class="figures">${series.map(renderFigure).join('')}</div>`;
	const whole =
		around.length > 0
			? `<details class="fold"><summary>Show the whole program, with its start and the reading of its input</summary>${draw(around)}</details>`
			: '';

	return `<section class="card stat"><h2>${inlineCode(group)}</h2>${main.length > 0 ? draw(main) : ''}${whole}</section>`;
}

/**
 * Lists every run in one folded table.
 *
 * @param {import('../../lib/measure/series.mjs').Series[]} list What was measured.
 * @returns {string} HTML, empty when nothing was measured.
 */
export function renderTable(list) {
	if (list.length === 0) {
		return '';
	}

	const rows = list.map(({ group, name, unit, base, head }) => {
		const cell = (values) => `<td>${values.map(FORMATS[unit]).join(', ')}</td>`;

		return `<tr><th scope="row">${inlineCode(group)}</th><td>${inlineCode(name)}</td>${cell(base)}${cell(head)}</tr>`;
	});

	return `<details><summary>Show every run as a table</summary><div class="scroll"><table><thead><tr><th>Measurement</th><th>Figure</th><th>Before</th><th>After</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></details>`;
}
