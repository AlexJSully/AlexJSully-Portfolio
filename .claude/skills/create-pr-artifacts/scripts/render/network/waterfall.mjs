// Draws the calls of one commit in the order in which they were made, each as a bar on a scale of time that both commits
// share.
import { escapeHtml, inlineCode, plural } from '../page.mjs';
import { formatMs } from '../performance/figures.mjs';
import { shapeOf } from './address.mjs';
import { sayEnd } from './say-calls.mjs';

/** The most rows that are shown before the rest is folded. */
const MOST_ROWS = 12;

/** The fewest calls of one kind, one after another, that share a row. */
const LEAST_GROUP = 4;

/** The narrowest bar, as a share of the scale in percent, and how many steps the scale has at most. */
const LEAST_WIDTH = 0.7;
const MOST_STEPS = 5;

/** Style of the calls. */
export const WATERFALL_STYLE = `
.falls{display:grid;gap:18px}
.fall>h3{display:flex;gap:8px;align-items:center;margin-bottom:6px}
.fall ol{margin:0;padding:0;list-style:none;border-top:1px solid var(--line)}
.call{display:grid;grid-template-columns:18px minmax(0,34%) minmax(0,1fr) 92px;gap:0 8px;align-items:center;padding:5px 6px 5px 4px;border-bottom:1px solid var(--line);font-size:13px}
.call--only{background:var(--mark-bg)}
.call .sign{font:700 14px/1 ui-monospace,monospace;color:var(--mark);text-align:center}
.call .what{min-width:0;overflow-wrap:anywhere;line-height:1.35}
.call .what small{display:block;color:var(--muted);font-size:12px}
.call .end{font-weight:600;font-variant-numeric:tabular-nums}
.call .end.bad{color:var(--red)}.call .end.worse{color:var(--amber)}
.before-side{--mark:var(--red);--mark-bg:var(--red-bg)}
.after-side{--mark:var(--green);--mark-bg:var(--green-bg)}
.call--moved{--mark:var(--amber)}
.time{position:relative;height:18px;background:repeating-linear-gradient(90deg,var(--line) 0 1px,transparent 1px var(--step))}
.time i{position:absolute;top:3px;height:12px;border-radius:3px;background:var(--bar);left:var(--x);width:max(var(--w),3px)}
.time i.good{--bar:var(--accent)}.time i.worse{--bar:var(--amber)}
.time i.bad{--bar:var(--red);background:repeating-linear-gradient(135deg,var(--red) 0 4px,color-mix(in srgb,var(--red) 45%,var(--card)) 4px 7px)}
.time u{position:absolute;top:8px;height:0;border-top:2px dotted var(--muted);left:var(--x);width:var(--w)}
.scale{display:grid;grid-template-columns:18px minmax(0,34%) minmax(0,1fr) 92px;gap:0 8px;padding:3px 6px 0 4px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.scale div{grid-column:3;position:relative;height:16px}
.scale span{position:absolute;left:var(--x);transform:translateX(-50%);white-space:nowrap}
.scale span:first-child{transform:none}
.none{padding:10px 6px;border-bottom:1px solid var(--line);color:var(--muted)}
.fall details{margin-top:4px}
@media (max-width:600px){.scale span:last-child{transform:translateX(-100%)}.scale span:nth-last-child(2):not(:first-child){visibility:hidden}.call{grid-template-columns:18px minmax(0,1fr) auto}.call .time{grid-column:2/-1;grid-row:2;margin-top:4px}.scale{grid-template-columns:18px minmax(0,1fr)}.scale div{grid-column:2}}
@media (forced-colors:active){.time i,.time u{forced-color-adjust:none}}
`;

/** Signs of the calls that only one commit makes, or makes elsewhere, with what a screen reader says. */
const MARKS = {
	base: { only: ['−', 'Only before the change: '], moved: ['↕', 'At another place after the change: '] },
	head: { only: ['+', 'Only after the change: '], moved: ['↕', 'At another place than before the change: '] },
};

/**
 * Joins calls in a row that differ only in which thing they ask for, such as one call for each item of a list.
 *
 * @param {import('../../lib/runs/read-calls.mjs').ReadCall[]} calls The calls.
 * @param {import('../../lib/runs/read-calls.mjs').Comparison[]} marks How each compares with the other commit.
 * @param {(call: import('../../lib/runs/read-calls.mjs').ReadCall) => string} nameOf Returns the address of a call as it is
 *     written.
 * @returns {{ calls: import('../../lib/runs/read-calls.mjs').ReadCall[], change: string, path: string }[]} The rows.
 */
export function groupCalls(calls, marks, nameOf) {
	const runs = [];

	calls.forEach((call, index) => {
		const { change } = marks[index];
		const kind = JSON.stringify([
			call.service,
			call.method,
			shapeOf(nameOf(call)),
			change,
			sayEnd(call).tone,
			call.retry > 0,
		]);
		const last = runs.at(-1);

		if (last?.kind === kind) {
			last.calls.push(call);
		} else {
			runs.push({ kind, change, calls: [call] });
		}
	});

	return runs.flatMap(({ calls: alike, change }) =>
		alike.length >= LEAST_GROUP
			? [{ calls: alike, change, path: shapeOf(nameOf(alike[0])) }]
			: alike.map((call) => ({ calls: [call], change, path: nameOf(call) })),
	);
}

/**
 * Chooses the steps of a scale of time.
 *
 * @param {number} longest The longest time in milliseconds.
 * @returns {{ end: number, step: number }} Where the scale ends, and how far its lines are apart.
 */
export function chooseScale(longest) {
	const least = Math.max(longest, 1) / MOST_STEPS;
	const power = 10 ** Math.floor(Math.log10(least));
	const step = [1, 2, 5, 10].map((factor) => factor * power).find((size) => size >= least);

	return { end: step * Math.ceil(Math.max(longest, 1) / step), step };
}

const share = (value, end) => `${((value / end) * 100).toFixed(2)}%`;

/** Says what a row is beside its address: its service, its attempt, and whether it repeats a call that had not failed. */
function describeRow({ calls }, names) {
	const [call] = calls;
	const wait = call.waitedMs >= 1 ? `, ${formatMs(call.waitedMs)} later` : '';

	return [
		names ? escapeHtml(call.service) : '',
		call.retry > 0 ? `attempt ${call.retry + 1}${wait}` : '',
		calls.every(({ isAgain }) => isAgain) ? 'asked again without a failure' : '',
	]
		.filter(Boolean)
		.join(' · ');
}

/** Draws one row. */
function renderRow(row, side, { end, names }) {
	const { calls, change, path } = row;
	const [sign, said] = MARKS[side][change] ?? ['', ''];
	const { text, tone } = sayEnd(calls[0]);
	const count = calls.length > 1 ? `${calls.length} × ` : '';
	const bars = calls.map((call) => {
		const wait =
			call.waitedMs >= 1
				? `<u style="--x:${share(call.start - call.waitedMs, end)};--w:${share(call.waitedMs, end)}"></u>`
				: '';
		const width = Math.max(((call.end - call.start) / end) * 100, LEAST_WIDTH).toFixed(2);
		const title = `${formatMs(call.start)} to ${formatMs(call.end)}: ${sayEnd(call).long}`;

		return `${wait}<i class="${sayEnd(call).tone}" style="--x:${share(call.start, end)};--w:${width}%" title="${escapeHtml(title)}"></i>`;
	});
	const about = describeRow(row, names);
	const times = `<span class="sr"> from ${formatMs(calls[0].start)} to ${formatMs(calls.at(-1).end)}, </span>`;

	return `<li class="call call--${change}"><span class="sign" aria-hidden="true">${sign}</span><span class="what"><span class="sr">${said}</span>${count}<code translate="no">${escapeHtml(`${calls[0].method} ${path}`)}</code>${about ? `<small>${about}</small>` : ''}</span><span class="time" aria-hidden="true">${bars.join('')}</span>${times}<span class="end ${tone}">${text}</span></li>`;
}

/**
 * Draws the calls of one commit.
 *
 * @param {'base' | 'head'} side The commit.
 * @param {import('../../lib/runs/compare-runs.mjs').Side} commit Its calls.
 * @param {{ end: number, step: number, names: boolean, nameOf: Parameters<typeof groupCalls>[2] }} scale The scale of time
 *     that both commits share, whether each call names its service, and how its address is written.
 * @returns {string} HTML.
 */
export function renderWaterfall(side, { calls, marks, figures }, scale) {
	const { end, step } = scale;
	const rows = groupCalls(calls, marks, scale.nameOf).map((row) => renderRow(row, side, scale));
	const ticks = Array.from({ length: Math.round(end / step) + 1 }, (_, index) => index * step);
	const more =
		rows.length > MOST_ROWS
			? `<details><summary>${inlineCode(`Show ${plural(rows.length - MOST_ROWS, 'more row')}`)}</summary><ol>${rows.slice(MOST_ROWS).join('')}</ol></details>`
			: '';
	const list =
		rows.length > 0
			? `<ol>${rows.slice(0, MOST_ROWS).join('')}</ol>${more}`
			: '<p class="none">No call at all.</p>';
	const axis = ticks.map((tick) => `<span style="--x:${share(tick, end)}">${formatMs(tick)}</span>`).join('');
	const heading = `${side === 'base' ? 'Before' : 'After'}<span class="chip">${plural(figures.calls, 'call')}</span>`;

	return `<div class="fall ${side === 'base' ? 'before' : 'after'}-side" style="--step:${share(step, end)}"><h3>${heading}</h3>${list}<div class="scale" aria-hidden="true"><div>${axis}</div></div></div>`;
}
