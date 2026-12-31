// Draws figures that were measured repeatedly on both commits: one dot for each run, beside what they come to.
import { median } from '../../lib/measure/series.mjs';
import { renderFold, renderSection } from '../parts/section.mjs';
import { escapeHtml, inlineCode, scrollable } from '../text/html.mjs';
import { formatOf, keepTogether, renderName, renderRunsBadge, sayName, sayRuns, toneOfRuns } from './figures.mjs';
import { TIMELINE_STYLE, renderTimeline } from './timeline.mjs';

/** Styles of the repeated runs. */
export const RUNS_STYLE = `
.figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:18px 36px}
.figure--long{grid-column:1/-1}
.figure h3{font-size:14px}
.figure .row{justify-content:space-between;margin-bottom:4px}
.runs{display:grid;grid-template-columns:max-content minmax(0,1fr) minmax(74px,max-content);gap:2px 12px;align-items:center;font-size:13px;font-variant-numeric:tabular-nums}
.runs strong{font-size:16px}
.track{position:relative;height:20px;margin:0 6px;background:linear-gradient(var(--edge),var(--edge)) center/100% 1px no-repeat}
.track i{position:absolute;top:4px;box-sizing:border-box;width:12px;height:12px;margin-left:-6px;border-radius:50%;box-shadow:0 0 0 2px var(--card);left:var(--x);background:var(--side)}
.track--before i{border:2.5px solid var(--side);background:var(--card)}
.track i::after{content:"";position:absolute;inset:-6px -4px}
.track i:hover{outline:2px solid var(--fg);outline-offset:1px}
.track b{position:absolute;top:0;width:2px;height:20px;margin-left:-1px;left:var(--x);background:var(--fg)}
.scale{grid-column:2;display:flex;justify-content:space-between;color:var(--muted)}
.fold .figures{margin-top:12px}
@media (max-width:480px){.runs{grid-template-columns:max-content minmax(0,1fr);grid-auto-flow:dense}.runs>:is(span:nth-child(3n),strong){text-align:right}.runs>div{grid-column:1/-1}}
@media (forced-colors:active){.track,.track i,.track b{forced-color-adjust:none}}
${TIMELINE_STYLE}`;

/** Draws every run of one figure as a dot on one scale, with a line at each median, and says how they compare. */
function renderFigure(series) {
	const { group, base, head, trace } = series;
	const format = formatOf(series);
	const [before, after] = [sayRuns(series, 'base'), sayRuns(series, 'head')];
	const largest = Math.max(...base, ...head) || 1;
	const at = (value) => `--x:${((value / largest) * 100).toFixed(1)}%`;
	const row = (label, colour, values) => {
		const dots = values.map(
			(value, index) =>
				`<i style="${at(value)}" data-tip="${label}, run ${index + 1} of ${values.length}: ${format(value)}"></i>`,
		);

		return `<span>${label}</span><div class="track${colour === '--older' ? ' track--before' : ''}" style="--side:var(${colour})">${dots.join('')}<b style="${at(median(values))}"></b></div>`;
	};
	// A scale that began near the runs would make their noise look large, so it says where it begins and ends.
	const scale = `<div class="scale"><span>${keepTogether(format(0))}</span><span>${keepTogether(format(largest))}</span></div>`;
	const label = `${group}, ${sayName(series)}: before ${before}, after ${after}`;

	return `<div class="figure tone--${toneOfRuns(series)}${trace ? ' figure--long' : ''}"><div class="row"><h3>${renderName(series)}</h3>${renderRunsBadge(series)}</div><div class="runs" role="img" aria-label="${escapeHtml(label)}">${row('Before', '--older', base)}<span>${keepTogether(before)}</span>${row('After', '--tone', head)}<strong>${keepTogether(after)}</strong>${scale}</div>${renderTimeline(series)}</div>`;
}

/**
 * Renders every run of one measurement as a card. The figures of a whole program, of which others are a part, are folded.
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
			? renderFold('The whole program, with its start and the reading of its input', draw(around), {
					isOpen: true,
				})
			: '';

	return renderSection(`Every run: ${inlineCode(group)}`, `${main.length > 0 ? draw(main) : ''}${whole}`, {
		className: 'stat',
	});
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

	const rows = list.map((series) => {
		const { group, base, head } = series;
		const cell = (values) => `<td>${values.map(formatOf(series)).join(', ')}</td>`;

		return `<tr><th scope="row">${inlineCode(group)}</th><td>${renderName(series)}</td>${cell(base)}${cell(head)}</tr>`;
	});

	return renderFold(
		'Every run as a table',
		`<div class="scroll"${scrollable('Every run')}><table><thead><tr><th>Measurement</th><th>Figure</th><th>Before</th><th>After</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`,
	);
}
