// Draws the calls of one commit in the order in which they were made, each as a bar on numbered steps that both commits
// share. The steps show which calls were open together, and no time.
import { placeCalls } from '../../lib/runs/place-calls.mjs';
import { escapeHtml, inlineCode, plural } from '../page.mjs';
import { formatMs } from '../performance/figures.mjs';
import { shapeOf } from './address.mjs';
import { sayEnd } from './say-calls.mjs';

/** The most rows that are shown before the rest is folded. */
const MOST_ROWS = 12;

/** The fewest calls of one kind, one after another, that share a row. */
const LEAST_GROUP = 4;

/** The most steps that are numbered. */
const MOST_NUMBERS = 8;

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
.steps{position:relative;height:18px;background:repeating-linear-gradient(90deg,var(--line) 0 1px,transparent 1px var(--step))}
.steps i{position:absolute;top:3px;height:12px;border-radius:3px;background:var(--bar);left:calc(var(--x) + 1px);width:max(var(--w) - 2px,3px)}
.steps i.good{--bar:var(--accent)}.steps i.worse{--bar:var(--amber)}
.steps i.bad{--bar:var(--red);background:repeating-linear-gradient(135deg,var(--red) 0 4px,color-mix(in srgb,var(--red) 45%,var(--card)) 4px 7px)}
.steps u{position:absolute;top:8px;height:0;border-top:2px dotted var(--muted);left:var(--x);width:var(--w)}
.scale{display:grid;grid-template-columns:18px minmax(0,34%) minmax(0,1fr) 92px;gap:0 8px;padding:3px 6px 0 4px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.scale div{grid-column:3;position:relative;height:16px}
.scale .unit{grid-column:2;text-align:right}
.scale div span{position:absolute;left:var(--x);transform:translateX(-50%);white-space:nowrap}
.none{padding:10px 6px;border-bottom:1px solid var(--line);color:var(--muted)}
.fall details{margin-top:4px}
@media (max-width:600px){.call{grid-template-columns:18px minmax(0,1fr) auto}.call .steps{grid-column:2/-1;grid-row:2;margin-top:4px}.scale{grid-template-columns:18px minmax(0,1fr)}.scale div{grid-column:2}}
@media (forced-colors:active){.steps i,.steps u{forced-color-adjust:none}}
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

const share = (value, steps) => `${((value / steps) * 100).toFixed(2)}%`;

/** Says on which steps something is, from the lines between steps where it starts and ends. */
const saySteps = (from, to) => (to - from === 1 ? `step ${to}` : `steps ${from + 1} to ${to}`);

/** Says what a row is beside its address: its service, its attempt, and whether it repeats a call that had not failed. */
function describeRow({ calls }, names) {
	const [call] = calls;
	const pause = call.waitedMs > 0 ? `, after a pause of ${formatMs(call.waitedMs)}` : '';

	return [
		names ? escapeHtml(call.service) : '',
		call.retry > 0 ? `attempt ${call.retry + 1}${pause}` : '',
		calls.every(({ isAgain }) => isAgain) ? 'asked again without a failure' : '',
	]
		.filter(Boolean)
		.join(' · ');
}

/** Draws one row. */
function renderRow(row, side, places, { steps, names }) {
	const { calls, change, path } = row;
	const [sign, said] = MARKS[side][change] ?? ['', ''];
	const { text, tone } = sayEnd(calls[0]);
	const count = calls.length > 1 ? `${calls.length} × ` : '';
	const placeOf = ({ number }) => places[number - 1];
	const at = (from, to) => `style="--x:${share(from, steps)};--w:${share(to - from, steps)}"`;
	const bars = calls.map((call) => {
		const { from, to, pausedFrom } = placeOf(call);
		const pause = pausedFrom === null ? '' : `<u ${at(pausedFrom, from)}></u>`;
		const title = `${saySteps(from, to)}: ${sayEnd(call).long}`;

		return `${pause}<i class="${sayEnd(call).tone}" ${at(from, to)} title="${escapeHtml(title)}"></i>`;
	});
	const about = describeRow(row, names);
	const lastStep = Math.max(...calls.map((call) => placeOf(call).to));
	const order = `<span class="sr"> on ${saySteps(placeOf(calls[0]).from, lastStep)}, </span>`;

	return `<li class="call call--${change}"><span class="sign" aria-hidden="true">${sign}</span><span class="what"><span class="sr">${said}</span>${count}<code translate="no">${escapeHtml(`${calls[0].method} ${path}`)}</code>${about ? `<small>${about}</small>` : ''}</span><span class="steps" aria-hidden="true">${bars.join('')}</span>${order}<span class="end ${tone}">${text}</span></li>`;
}

/**
 * Draws the calls of one commit.
 *
 * @param {'base' | 'head'} side The commit.
 * @param {import('../../lib/runs/compare-runs.mjs').Side} commit Its calls.
 * @param {{ steps: number, names: boolean, nameOf: Parameters<typeof groupCalls>[2] }} scale How many steps both commits share,
 *     whether each call names its service, and how its address is written.
 * @returns {string} HTML.
 */
export function renderWaterfall(side, { calls, marks, figures }, scale) {
	const { steps } = scale;
	const { places } = placeCalls(calls);
	const rows = groupCalls(calls, marks, scale.nameOf).map((row) => renderRow(row, side, places, scale));
	const apart = Math.ceil(steps / MOST_NUMBERS);
	const numbers = Array.from({ length: Math.ceil(steps / apart) }, (_, index) => index * apart + 1);
	const more =
		rows.length > MOST_ROWS
			? `<details><summary>${inlineCode(`Show ${plural(rows.length - MOST_ROWS, 'more row')}`)}</summary><ol>${rows.slice(MOST_ROWS).join('')}</ol></details>`
			: '';
	const list =
		rows.length > 0
			? `<ol>${rows.slice(0, MOST_ROWS).join('')}</ol>${more}`
			: '<p class="none">No call at all.</p>';
	const axis = numbers.map((number) => `<span style="--x:${share(number - 0.5, steps)}">${number}</span>`).join('');
	const heading = `${side === 'base' ? 'Before' : 'After'}<span class="chip">${plural(figures.calls, 'call')}</span>`;

	return `<div class="fall ${side === 'base' ? 'before' : 'after'}-side" style="--step:${share(apart, steps)}"><h3>${heading}</h3>${list}<div class="scale" aria-hidden="true"><span class="unit">Step</span><div>${axis}</div></div></div>`;
}
