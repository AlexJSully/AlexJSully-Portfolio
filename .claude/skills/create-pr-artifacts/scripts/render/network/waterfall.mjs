// Draws the calls of both commits in the order in which they were made, each as a bar on numbered steps that both commits
// share. The steps show which calls were open together, and no time.
import { placeCalls } from '../../lib/runs/place-calls.mjs';
import { NAMES_HEIGHT, renderComparison, renderModes, stackStyle } from '../parts/compare.mjs';
import { renderViewer } from '../parts/viewer.mjs';
import { escapeHtml, plural } from '../text/html.mjs';
import { shapeOf } from './address.mjs';
import { nameBehaviour, renderBehaviour } from './behaviour.mjs';
import { sayEnd } from './say-calls.mjs';

/** The most rows that are shown before a reader asks for every call. */
const MOST_ROWS = 12;

/** The fewest calls of one kind, one after another, that share a row. */
const LEAST_GROUP = 4;

/** The most steps that are numbered. */
const MOST_NUMBERS = 8;

/** More pixels than any page is wide, so that the calls of both commits always stand above each other. */
const ANY_WIDTH = 99999;

/** Ways to compare in which both commits are in one place, where a call that both make has one row. */
const OVERLAID = '.viewer[data-calls]:not(:has([name^=mode][value=split]:checked))';

/** Style of the calls. */
export const WATERFALL_STYLE = `
${stackStyle(ANY_WIDTH, '[data-calls]')}
[data-calls] .shot ol{margin:0;padding:0;list-style:none}
[data-calls] .gap{display:none}
[data-calls] .scale{padding-bottom:14px}
[data-calls] .side-name--after{border-top:1px solid var(--line)}
${OVERLAID} .panes{align-content:start;grid-template-areas:none;grid-template-columns:[before-name-start picture-start] 1fr [before-name-end after-name-start] 1fr [after-name-end picture-end];grid-template-rows:[before-name-start after-name-start] ${NAMES_HEIGHT}px [before-name-end after-name-end picture-start] repeat(var(--rows),auto) [picture-end]}
${OVERLAID} .shot{display:grid;grid-template-rows:subgrid;grid-template-columns:minmax(0,1fr)}
${OVERLAID} .shot ol{display:grid;grid-row:1/-2;grid-template-rows:subgrid}
${OVERLAID} .side-name--after{border-top:0}
${OVERLAID} .scale{grid-row:-2/-1}
${OVERLAID} .gap{display:block;border-bottom:1px solid var(--line)}
${OVERLAID} .none{display:none}
@media not print{[data-calls]:not(:has(.every :checked)) .later{display:none!important}}
.every{display:inline-flex;gap:6px;align-items:center;font-size:13px;cursor:pointer}
.call{display:grid;grid-template-columns:18px minmax(0,34%) minmax(0,1fr) 92px;gap:0 8px;align-items:center;padding:5px 6px 5px 4px;border-bottom:1px solid var(--line);font-size:13px}
.call--only{background:var(--mark-bg)}
.call .sign{font:700 14px/1 ui-monospace,monospace;color:var(--mark);text-align:center}
.call .what{min-width:0;overflow-wrap:anywhere;line-height:1.35}
.call .what small{display:block;color:var(--muted);font-size:13px}
.call .did{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;margin-top:3px;font-size:13px}
.call .end{font-weight:600;font-variant-numeric:tabular-nums}
.call .end:is(.bad,.worse){color:var(--worse)}
.before-side{--mark:var(--removed);--mark-bg:var(--removed-bg)}
.after-side{--mark:var(--new);--mark-bg:var(--new-bg)}
.call--moved{--mark:var(--changed)}
.steps{position:relative;height:18px;background:repeating-linear-gradient(90deg,var(--edge) 0 1px,transparent 1px var(--step))}
.steps i{position:absolute;top:3px;height:12px;border-radius:3px;background:var(--bar);left:calc(var(--x) + 1px);width:max(var(--w) - 2px,3px)}
.steps i.good{--bar:var(--better)}.steps i.worse{--bar:var(--worse)}
.steps i::after{content:"";position:absolute;inset:-6px 0}
.steps i.bad{background:repeating-linear-gradient(135deg,var(--worse) 0 4px,color-mix(in srgb,var(--worse) 45%,var(--card)) 4px 7px)}
.steps u{position:absolute;top:8px;height:0;border-top:2px dotted var(--muted);left:var(--x);width:var(--w)}
.scale{display:grid;grid-template-columns:18px minmax(0,34%) minmax(0,1fr) 92px;gap:0 8px;padding:3px 6px 0 4px;color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
.scale div{grid-column:3;position:relative;height:16px}
.scale .unit{grid-column:2;text-align:right}
.scale div span{position:absolute;left:var(--x);transform:translateX(-50%);white-space:nowrap}
.none{padding:10px 6px;border-bottom:1px solid var(--line);color:var(--muted)}
@media (max-width:600px){.call{grid-template-columns:18px minmax(0,1fr) auto}.call .steps{grid-column:2/-1;grid-row:2;margin-top:4px}.scale{grid-template-columns:18px minmax(0,1fr)}.scale div{grid-column:2}}
@media (forced-colors:active){.steps i,.steps u{forced-color-adjust:none}}
`;

/** Signs of the calls that only one commit makes, or makes elsewhere, with what a screen reader says. */
const MARKS = {
	base: { only: ['−', 'Only before the change: '], moved: ['↕', 'At another place after the change: '] },
	head: { only: ['+', 'Only after the change: '], moved: ['↕', 'At another place than before the change: '] },
};

/**
 * One row, which both commits share.
 *
 * @typedef {object} Row
 * @property {import('../../lib/runs/read-calls.mjs').ReadCall[]} base Its calls on the base commit, empty when that makes none.
 * @property {import('../../lib/runs/read-calls.mjs').ReadCall[]} head Its calls on the head commit.
 * @property {string} change How the calls compare: `same`, `only` or `moved`.
 * @property {string} path The address as it is written.
 */

/** Puts the calls that both commits make in the same order beside each other, and any other call by itself. */
function pairCalls(base, head) {
	const pairs = [];
	let next = 0;
	const addHeadUntil = (end) => {
		for (; next < end; next += 1) {
			pairs.push({ head: head.calls[next], change: head.marks[next].change });
		}
	};

	base.calls.forEach((call, index) => {
		const { change, partner } = base.marks[index];

		if (change !== 'same') {
			pairs.push({ base: call, change });

			return;
		}

		addHeadUntil(partner);
		pairs.push({ base: call, head: head.calls[partner], change });
		next = partner + 1;
	});
	addHeadUntil(head.calls.length);

	return pairs;
}

/**
 * Lists the rows of both commits. Four or more calls in a row that differ only in which thing they ask for, such as one call
 * for each item of a list, share one.
 *
 * @param {Pick<import('../../lib/runs/compare-runs.mjs').Side, 'calls' | 'marks'>} base The calls of the base commit.
 * @param {Pick<import('../../lib/runs/compare-runs.mjs').Side, 'calls' | 'marks'>} head The calls of the head commit.
 * @param {(call: import('../../lib/runs/read-calls.mjs').ReadCall) => string} nameOf Returns the address of a call as it is
 *     written.
 * @returns {Row[]} The rows, in the order of the calls of each commit.
 */
export function listRows(base, head, nameOf) {
	const runs = [];
	const kindOf = (call) =>
		call && [
			call.service,
			call.method,
			shapeOf(nameOf(call)),
			sayEnd(call).text,
			nameBehaviour(call)?.label ?? null,
		];

	for (const pair of pairCalls(base, head)) {
		const kind = JSON.stringify([pair.change, kindOf(pair.base) ?? null, kindOf(pair.head) ?? null]);

		if (runs.at(-1)?.kind === kind) {
			runs.at(-1).pairs.push(pair);
		} else {
			runs.push({ kind, pairs: [pair] });
		}
	}

	return runs.flatMap(({ pairs }) => {
		const isJoined = pairs.length >= LEAST_GROUP;
		const groups = isJoined ? [pairs] : pairs.map((pair) => [pair]);

		return groups.map((group) => {
			const [first] = group;
			const name = nameOf(first.base ?? first.head);
			const callsOf = (side) => group.flatMap((pair) => pair[side] ?? []);

			return {
				base: callsOf('base'),
				head: callsOf('head'),
				change: first.change,
				path: isJoined ? shapeOf(name) : name,
			};
		});
	});
}

const share = (value, steps) => `${((value / steps) * 100).toFixed(2)}%`;

/** Says on which steps something is, from the lines between steps where it starts and ends. */
const saySteps = (from, to) => (to - from === 1 ? `step ${to}` : `steps ${from + 1} to ${to}`);

/** Returns an address as HTML that may break before each of its parts. */
const breakable = (address) => escapeHtml(address).replace(/(?<=[^\s/])\//g, '<wbr>/');

/** Draws the row of one commit, which is empty when only the other one makes the call. */
function renderRow({ calls, change, path }, { side, places, steps, hasNames, isLater }) {
	const later = isLater ? ' later' : '';

	if (calls.length === 0) {
		return `<li class="gap${later}" aria-hidden="true"></li>`;
	}

	const [sign, said] = MARKS[side][change] ?? ['', ''];
	const { text, tone } = sayEnd(calls[0]);
	const count = calls.length > 1 ? `${calls.length} × ` : '';
	const placeOf = ({ number }) => places[number - 1];
	const at = (from, to) => `style="--x:${share(from, steps)};--w:${share(to - from, steps)}"`;
	const bars = calls.map((call) => {
		const { from, to, pausedFrom } = placeOf(call);
		const pause = pausedFrom === null ? '' : `<u ${at(pausedFrom, from)}></u>`;
		const title = `${saySteps(from, to)}: ${sayEnd(call).long}`;

		return `${pause}<i class="${sayEnd(call).tone}" ${at(from, to)} data-tip="${escapeHtml(title)}"></i>`;
	});
	const about = `${hasNames ? `<small>${escapeHtml(calls[0].service)}</small>` : ''}${renderBehaviour(calls)}`;
	const lastStep = Math.max(...calls.map((call) => placeOf(call).to));
	const order = `<span class="sr"> on ${saySteps(placeOf(calls[0]).from, lastStep)}, </span>`;

	return `<li class="call call--${change}${later}"><span class="sign" aria-hidden="true">${sign}</span><span class="what"><span class="sr">${said}</span>${count}<code translate="no">${breakable(`${calls[0].method} ${path}`)}</code>${about}</span><span class="steps" aria-hidden="true">${bars.join('')}</span>${order}<span class="end ${tone}">${text}</span></li>`;
}

/** Draws the calls of one commit. */
function renderSide(side, calls, { rows, steps, hasNames }) {
	const { places } = placeCalls(calls);
	const apart = Math.ceil(steps / MOST_NUMBERS);
	const numbers = Array.from({ length: Math.ceil(steps / apart) }, (_, index) => index * apart + 1);
	const axis = numbers.map((number) => `<span style="--x:${share(number - 0.5, steps)}">${number}</span>`).join('');
	const drawn = rows.map(({ [side]: own, change, path }, index) =>
		renderRow({ calls: own, change, path }, { side, places, steps, hasNames, isLater: index >= MOST_ROWS }),
	);
	const none = calls.length === 0 ? '<p class="none">No call at all.</p>' : '';

	return `${none}<ol class="${side === 'base' ? 'before' : 'after'}-side" style="--step:${share(apart, steps)}">${drawn.join('')}</ol><div class="scale" aria-hidden="true"><span class="unit">Step</span><div>${axis}</div></div>`;
}

/**
 * Draws the calls of both commits in one situation, above each other or in one place.
 *
 * @param {string} view Name of the drawing, unique on the page.
 * @param {{ title: string, base: import('../../lib/runs/compare-runs.mjs').Side, head: import('../../lib/runs/compare-runs.mjs').Side }} situation
 *     The situation, with the calls of both commits.
 * @param {{ hasNames: boolean, nameOf: Parameters<typeof listRows>[2] }} scale Whether each call names its service, and how
 *     its address is written.
 * @returns {string} HTML.
 */
export function renderWaterfalls(view, { title, base, head }, { hasNames, nameOf }) {
	const rows = listRows(base, head, nameOf);
	const steps = Math.max(1, ...[base, head].map(({ calls }) => placeCalls(calls).steps));
	const sideOf = (side, word, { calls }) => ({
		name: `${word}: ${calls.length > 0 ? plural(calls.length, 'call') : 'no call'}`,
		picture: renderSide(side, calls, { rows, steps, hasNames }),
	});
	const every =
		rows.length > MOST_ROWS
			? '<label class="every end"><input type="checkbox" autocomplete="off">Show every call</label>'
			: '';

	return renderViewer(
		`${renderModes(view, 'split', 'Top and bottom')}${every}`,
		renderComparison({
			label: `Calls before and after: ${title}`,
			sides: { before: sideOf('base', 'Before', base), after: sideOf('head', 'After', head) },
		}),
		` data-calls style="--rows:${rows.length + 1}"`,
	);
}
