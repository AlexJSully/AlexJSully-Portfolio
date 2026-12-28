// Draws a figure over the time of one run, for each commit, so that a stutter or a leak shows as a shape.
import { escapeHtml } from '../page.mjs';
import { FORMATS } from './figures.mjs';

/** Size of one drawing in its own units, which stretch to the width of the page. */
const [WIDTH, HEIGHT] = [600, 60];

/** What a figure has to stay under, by its unit. */
const LIMITS = { ms: { value: 1000 / 60, text: '16.7 ms, for 60 frames a second' } };

/** The least that a scale reaches, in limits, so that a run without a stutter does not look like one. */
const LEAST_SCALE = 2;

/** Styles of the drawings. */
export const TIMELINE_STYLE = `
.timeline{display:grid;grid-template-columns:max-content minmax(0,1fr) max-content;gap:4px 12px;margin-top:8px;font-size:12px;font-variant-numeric:tabular-nums}
.timeline svg{display:block;width:100%;height:${HEIGHT}px;border-bottom:1px solid var(--muted);background:var(--inset)}
.timeline path{fill:none;stroke:var(--side);stroke-width:1.5;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.timeline line{stroke:var(--fg);stroke-dasharray:4 4;vector-effect:non-scaling-stroke;opacity:.6}
.timeline .axis{display:flex;justify-content:space-between;grid-column:2;color:var(--muted)}
.timeline p{grid-column:2/-1;color:var(--muted)}
@media (forced-colors:active){.timeline path,.timeline line{forced-color-adjust:none}}
`;

/**
 * Draws one run of each commit over time, both on the same scales.
 *
 * @param {import('../../lib/measure/series.mjs').Series} series A figure with a trace.
 * @returns {string} HTML, empty when the figure has none.
 */
export function renderTimeline({ name, unit, trace }) {
	if (!trace) {
		return '';
	}

	const limit = LIMITS[unit];
	const all = [...trace.base, ...trace.head];
	const lasted = Math.max(...all.map(([time]) => time)) || 1;
	const top = Math.max(...all.map(([, value]) => value), (limit?.value ?? 0) * LEAST_SCALE) || 1;
	const across = (time) => ((time / lasted) * WIDTH).toFixed(1);
	const up = (value) => (HEIGHT - (value / top) * (HEIGHT - 2)).toFixed(1);
	const row = (label, colour, points) => {
		const most = `most ${FORMATS[unit](Math.max(...points.map(([, value]) => value)))}`;
		const line = limit ? `<line x1="0" x2="${WIDTH}" y1="${up(limit.value)}" y2="${up(limit.value)}"/>` : '';
		const path = points.map(([time, value], index) => `${index ? 'L' : 'M'}${across(time)} ${up(value)}`).join('');

		return `<span>${label}</span><svg viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(`${name} over time, ${label.toLowerCase()}: ${most}`)}" style="--side:var(${colour})">${line}<path d="${path}"/></svg><span>${most}</span>`;
	};

	return `<div class="timeline">${row('Before', '--before', trace.base)}${row('After', '--tone', trace.head)}<div class="axis"><span>0 s</span><span>${(lasted / 1000).toFixed(1)} s</span></div><p>One run of each commit while the steps run, the one with the middle figure.${limit ? ` Dashed line: ${limit.text}.` : ''}</p></div>`;
}
