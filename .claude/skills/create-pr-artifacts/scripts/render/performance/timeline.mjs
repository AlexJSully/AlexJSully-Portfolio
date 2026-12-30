// Draws a figure over the time of one run, for each commit, so that a stutter or a leak shows as a shape. A reader who
// points at it, or moves along it with the keyboard, reads each measured value with its time.
import { escapeHtml, handler } from '../text/html.mjs';
import { FORMATS, sayPair } from './figures.mjs';

/** Size of one drawing in its own units, which stretch to the width of the page. */
const [WIDTH, HEIGHT] = [600, 60];

/** What a figure has to stay under, by its unit. */
const LIMITS = { ms: { value: 1000 / 60, text: '16.7 ms, for 60 frames a second' } };

/** The least that a scale reaches, in limits, so that a run without a stutter does not look like one. */
const LEAST_SCALE = 2;

/** Width of the handle in pixels. Half of it reaches past each end, so that its middle stands at the time it reads. */
const HANDLE = 16;

/** Styles of the drawings. */
export const TIMELINE_STYLE = `
.timeline{display:grid;grid-template-columns:max-content minmax(0,1fr) max-content;gap:4px 12px;margin-top:8px;font-size:13px;font-variant-numeric:tabular-nums}
.plot{position:relative;border-bottom:1px solid var(--muted);background:var(--inset);cursor:crosshair;touch-action:pan-y}
.plot svg{display:block;width:100%;height:${HEIGHT}px}
.plot path{fill:none;stroke:var(--side);stroke-width:1.5;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.plot line{stroke:var(--muted);stroke-dasharray:4 4;vector-effect:non-scaling-stroke}
.plot :is(i,b){position:absolute;left:var(--x);pointer-events:none}
.plot i{top:0;bottom:0;width:1px;background:var(--fg)}
.plot b{top:var(--y);width:9px;height:9px;margin:-4.5px 0 0 -4px;border:2px solid var(--card);border-radius:50%;background:var(--fg)}
.timeline:not(.is-read) .plot :is(i,b){display:none}
.timeline .axis{display:flex;justify-content:space-between;grid-column:2;color:var(--muted)}
.timeline input{grid-column:2;width:calc(100% + ${HANDLE}px);height:24px;margin:0 -${HANDLE / 2}px;accent-color:var(--accent);cursor:ew-resize}
.timeline p{grid-column:1/-1}
.timeline .read{min-height:1.5em;font-size:13px;font-weight:600}
@media (pointer:coarse){.timeline input{height:44px}}
@media (max-width:600px){.timeline{grid-template-columns:max-content minmax(0,1fr)}.timeline .most{grid-column:2}}
@media (forced-colors:active){.plot :is(path,line,i,b){forced-color-adjust:none}}
@media print{.timeline :is(input,.read){display:none}}
`;

/**
 * Runs in the page: reads the values at a time, from the pointer over a drawing, or from the handle below both. Each commit
 * shows the point that was measured closest to that time, with its own time, and never a value between two points.
 */
function readTimeline(event) {
	const chart = event.currentTarget;
	const slider = chart.querySelector('input');
	const plots = [...chart.querySelectorAll('.plot')];
	const courses = plots.map((plot) => JSON.parse(plot.dataset.points));
	const { type, key, target } = event;
	let time = Number(slider.value);

	if (type === 'keydown') {
		const times = [...new Set(courses.flat().map(([at]) => at))].sort((one, other) => one - other);
		const isBack = ['ArrowLeft', 'ArrowDown'].includes(key);

		if (target !== slider || !(isBack || ['ArrowRight', 'ArrowUp', 'Home', 'End'].includes(key))) {
			return;
		}

		event.preventDefault();

		if (key === 'Home' || key === 'End') {
			time = times.at(key === 'Home' ? 0 : -1);
		} else {
			time = (isBack ? times.findLast((at) => at < time) : times.find((at) => at > time)) ?? time;
		}
	} else if (type !== 'input') {
		const plot = target.closest('.plot');

		if (!plot) {
			return;
		}

		const { left, width } = plot.getBoundingClientRect();

		time = Math.min(1, Math.max(0, (event.clientX - left) / width)) * Number(slider.max);
	}

	const read = plots.map((plot, index) => {
		const near = courses[index].reduce((best, point) =>
			Math.abs(point[0] - time) < Math.abs(best[0] - time) ? point : best,
		);
		const [at, height, value] = near;

		plot.style.setProperty('--x', `${(at / Number(slider.max)) * 100}%`);
		plot.style.setProperty('--y', `${height}%`);

		return `${index === 0 ? 'Before' : 'after'} ${value} at ${(at / 1000).toFixed(3)} s`;
	});

	slider.value = time;
	slider.setAttribute('aria-valuetext', read.join(', '));
	chart.querySelector('.read').textContent = read.join(', ');
	chart.classList.add('is-read');
}

/** The attributes of the chart. The code stands in one of them, which the others call. */
const READABLE = ` oninput="${handler(readTimeline)}"${['pointermove', 'pointerdown', 'keydown']
	.map((type) => ` on${type}="this.oninput(event)"`)
	.join('')}`;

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
	const format = FORMATS[unit];
	const all = [...trace.base, ...trace.head];
	const lasted = Math.max(...all.map(([time]) => time)) || 1;
	const top = Math.max(...all.map(([, value]) => value), (limit?.value ?? 0) * LEAST_SCALE) || 1;
	const across = (time) => ((time / lasted) * WIDTH).toFixed(1);
	const up = (value) => (HEIGHT - (value / top) * (HEIGHT - 2)).toFixed(1);
	const [mostBefore, mostAfter] = sayPair(
		[trace.base, trace.head].map((points) => Math.max(...points.map(([, value]) => value))),
		format,
	);
	const row = (label, colour, points, reached) => {
		const most = `most ${reached}`;
		const line = limit ? `<line x1="0" x2="${WIDTH}" y1="${up(limit.value)}" y2="${up(limit.value)}"/>` : '';
		const path = points.map(([time, value], index) => `${index ? 'L' : 'M'}${across(time)} ${up(value)}`).join('');
		const readable = points.map(([time, value]) => [
			time,
			Number(((up(value) / HEIGHT) * 100).toFixed(1)),
			format(value),
		]);

		return `<span>${label}</span><div class="plot" style="--side:var(${colour})" data-points="${escapeHtml(JSON.stringify(readable))}"><svg viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(`${name} over time, ${label.toLowerCase()}: ${most}`)}">${line}<path d="${path}"/></svg><i></i><b></b></div><span class="most">${most}</span>`;
	};

	return `<div class="timeline"${READABLE}>${row('Before', '--older', trace.base, mostBefore)}${row('After', '--tone', trace.head, mostAfter)}<div class="axis"><span>0 s</span><span>${(lasted / 1000).toFixed(1)} s</span></div><input type="range" min="0" max="${lasted}" step="any" value="0" autocomplete="off" aria-label="${escapeHtml(`Time in the run, for ${name}`)}"><p class="read">Point at the chart, or move the handle, to read each value.</p><p class="muted">One run of each commit while the steps run, the one with the middle figure. Only measured points are read, each with its own time.${limit ? ` Dashed line: ${limit.text}.` : ''}</p></div>`;
}
