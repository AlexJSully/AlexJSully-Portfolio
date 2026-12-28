// Draws figures that were measured repeatedly on both commits, one dot for each run.
import { median } from '../../lib/measure/series.mjs';
import { escapeHtml, inlineCode } from '../page.mjs';
import { FORMATS, isClear, isUnchanged, toneOfRuns } from './figures.mjs';

/** Styles of the repeated runs. */
export const RUNS_STYLE = `
.runs{display:grid;grid-template-columns:max-content minmax(0,1fr) max-content;gap:4px 12px;align-items:center;font-size:12px;font-variant-numeric:tabular-nums}
.track{position:relative;height:20px;margin:0 6px;background:linear-gradient(var(--line),var(--line)) center/100% 1px no-repeat}
.track i{position:absolute;top:5px;width:10px;height:10px;margin-left:-5px;border-radius:50%;opacity:.65;left:var(--x);background:var(--side)}
.track b{position:absolute;top:0;width:2px;height:20px;margin-left:-1px;left:var(--x);background:var(--fg)}
.series{margin-top:14px;display:grid;gap:10px}
.series h4{margin:0;font-size:13px;font-weight:400;color:var(--muted)}
.fold{margin-top:14px}
@media (forced-colors:active){.track,.track i,.track b{forced-color-adjust:none}}
`;

/** Draws every run of one figure as a dot, with a line at each median. */
function renderFigure(series) {
	const { group, name, unit, base, head } = series;
	const format = FORMATS[unit];
	const largest = Math.max(...base, ...head) || 1;
	const at = (value) => `--x:${((value / largest) * 100).toFixed(1)}%`;
	const row = (label, colour, values) => {
		const middle = median(values);
		const dots = values.map((value) => `<i style="${at(value)}" title="${format(value)}"></i>`);

		return `<span>${label}</span><div class="track" style="--side:var(${colour})">${dots.join('')}<b style="${at(middle)}"></b></div><span>${format(middle)}</span>`;
	};
	const label = `${group}, ${name}: median before ${format(median(base))}, median after ${format(median(head))}`;

	return `<div><h4>${inlineCode(name)}</h4><div class="runs tone--${toneOfRuns(series)}" role="img" aria-label="${escapeHtml(label)}">${row('Before', '--before', base)}${row('After', '--tone', head)}</div></div>`;
}

/** Draws the figures of each measurement under its name. */
function renderGroups(list) {
	return Object.entries(Object.groupBy(list, ({ group }) => group))
		.map(
			([group, figures]) =>
				`<div class="series"><h3>${inlineCode(group)}</h3>${figures.map(renderFigure).join('')}</div>`,
		)
		.join('');
}

/** Lists every run in one table. */
function renderTable(list) {
	const rows = list.map(({ group, name, unit, base, head }) => {
		const cell = (values) => `<td>${values.map(FORMATS[unit]).join(', ')}</td>`;

		return `<tr><th scope="row">${inlineCode(group)}</th><td>${inlineCode(name)}</td>${cell(base)}${cell(head)}</tr>`;
	});

	return `<details class="fold"><summary>Show every run as a table</summary><div class="scroll"><table><thead><tr><th>Measurement</th><th>Figure</th><th>Before</th><th>After</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></details>`;
}

/**
 * Renders a card of repeated runs.
 *
 * @param {import('../../lib/measure/series.mjs').Series[]} list What was measured.
 * @returns {string} HTML, empty when nothing was measured.
 */
export function renderRuns(list) {
	if (list.length === 0) {
		return '';
	}

	const kindOf = (series) => {
		if (series.around) {
			return 'around';
		}

		return isClear(series) || isUnchanged(series) ? 'known' : 'unclear';
	};
	const { known = [], unclear = [], around = [] } = Object.groupBy(list, kindOf);
	const fold = (series, summary) =>
		series.length > 0 ? `<details class="fold"><summary>${summary}</summary>${renderGroups(series)}</details>` : '';

	return `<section class="card"><h2>Every run</h2><p class="muted">Each dot is one run, and the line is the median. Every scale starts at zero.</p>${renderGroups(known)}${fold(unclear, 'Show the figures without a clear difference')}${fold(around, 'Show the whole program, with its start and the reading of its input')}${renderTable(list)}</section>`;
}
