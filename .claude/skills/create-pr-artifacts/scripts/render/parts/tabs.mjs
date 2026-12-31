// Shows a choice as one row of tabs. Where they do not all fit, the row scrolls sideways, and says so with a tab that is cut
// off, buttons at its ends, a scrollbar, and the place of the chosen one.
import { LEAST_TOUCH, escapeHtml } from '../text/html.mjs';

/** The least width in pixels of a tab in a row that shows all of them. */
const LEAST_WIDTH = 160;

/** Space between two tabs, and between the row and a button beside it, in pixels. */
const GAP = 8;

/** Width in pixels of a button at an end of the row, and of the fade beside it. */
const BUTTON_WIDTH = 32;
const FADE_WIDTH = 36;

/** Height in pixels of the scrollbar, and the space above it. */
const SCROLLBAR = 10;
const ABOVE_SCROLLBAR = 6;

/** The part of a row that a button scrolls it by. */
const STRIDE = 0.8;

/**
 * How many tabs a row shows when it scrolls, from the least width of the page in pixels at which it does. The last of them
 * is cut off, so that a reader sees that there are more.
 */
const IN_VIEW = [
	[0, 1.4],
	[480, 2.4],
	[760, 3.4],
	[1000, 4.4],
];

/** Returns the width of a tab in a row that shows `count` of them. */
const widthFor = (count) => `calc((100cqi - ${2 * (BUTTON_WIDTH + GAP) + Math.floor(count) * GAP}px)/${count})`;

/** Style of every row of tabs. */
export const TABS_STYLE = `
.strip{container-type:inline-size;margin:0 0 12px}
.strip fieldset{min-width:0;margin:0;padding:0;border:0}
.strip-at{display:none;margin:0 0 6px;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.strip-row{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:${GAP}px}
.strip-list{position:relative;display:flex;gap:${GAP}px;overflow-x:auto;overscroll-behavior-x:contain}
.strip-list::-webkit-scrollbar{height:${SCROLLBAR}px}
.strip-list::-webkit-scrollbar-track{border-radius:${SCROLLBAR / 2}px;background:var(--inset)}
.strip-list::-webkit-scrollbar-thumb{border-radius:${SCROLLBAR / 2}px;background:var(--muted)}
@supports not selector(::-webkit-scrollbar){.strip-list{scrollbar-color:var(--muted) var(--inset)}}
.strip label{position:relative;box-sizing:border-box;flex:1 1 0;min-width:${LEAST_WIDTH}px;display:grid;gap:2px;align-content:start;padding:9px 12px;border:1px solid var(--edge);border-radius:8px;background:var(--inset);font-weight:600;overflow-wrap:anywhere;cursor:pointer}
.strip label:hover{border-color:var(--accent)}
.strip label:active{background:var(--accent-bg)}
.strip label:has(:checked){border-color:var(--accent);background:var(--accent-bg)}
.strip label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:-3px}
.strip label span{font-size:13px;font-weight:400}
.strip-go{display:none;width:${BUTTON_WIDTH}px;min-height:${LEAST_TOUCH}px;padding:0;border:1px solid var(--edge);border-radius:8px;background:var(--card);color:var(--accent);font:700 20px/1 system-ui,sans-serif;cursor:pointer}
.strip-go:hover{border-color:var(--accent);background:var(--accent-bg)}
.strip-go[aria-disabled=true]{border-color:var(--line);background:var(--inset);color:var(--muted);opacity:.4;cursor:not-allowed}
.strip-list+.strip-go::before,.strip-go:has(+.strip-list)::before{content:"";position:absolute;top:0;bottom:${SCROLLBAR + ABOVE_SCROLLBAR}px;z-index:1;width:${FADE_WIDTH}px;pointer-events:none}
.strip-go:has(+.strip-list)::before{left:${BUTTON_WIDTH + GAP}px;background:linear-gradient(to left,transparent,var(--card))}
.strip-list+.strip-go::before{right:${BUTTON_WIDTH + GAP}px;background:linear-gradient(to right,transparent,var(--card))}
.strip-go[aria-disabled=true]::before{display:none}
@media (prefers-reduced-motion:no-preference){.strip-list{scroll-behavior:smooth}}
@media print{.strip-list{flex-wrap:wrap;overflow:visible}.strip :is(.strip-at,.strip-go){display:none!important}}
`;

/** Returns the styles that make a row of `count` tabs scroll on a page that has no room for all of them. */
function scrollStyle(name, count) {
	const tabs = `.strip:has([name=${name}])`;
	const last = count * LEAST_WIDTH + (count - 1) * GAP - 1;
	const widths = IN_VIEW.filter(([from]) => from <= last).map(
		([from, shown]) =>
			`@container (min-width:${from}px) and (max-width:${last}px){${tabs} label{flex:none;width:${widthFor(shown)};min-width:0}}`,
	);

	return `@container (max-width:${last}px){${tabs} .strip-at{display:block}${tabs} .strip-row{grid-template-columns:${BUTTON_WIDTH}px minmax(0,1fr) ${BUTTON_WIDTH}px}${tabs} .strip-go{display:block}${tabs} .strip-list{padding-bottom:${ABOVE_SCROLLBAR}px}}\n${widths.join('\n')}`;
}

/**
 * Runs in the page when a row scrolls or a tab is picked: brings the picked one to the middle by scrolling the row alone, and
 * never the page, and says which button leads nowhere.
 */
function onTabs({ type, target, currentTarget: list }) {
	if (type === 'change') {
		const tab = target.closest('label');

		list.scrollTo({ left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2 });
	}

	const rest = list.scrollWidth - list.clientWidth - list.scrollLeft;

	list.previousElementSibling.setAttribute('aria-disabled', list.scrollLeft < 1);
	list.nextElementSibling.setAttribute('aria-disabled', rest < 1);
}

/** Renders a button at an end of the row, which scrolls the row alone. */
function renderGo(label, sign, by) {
	const list = `this.${by < 0 ? 'nextElementSibling' : 'previousElementSibling'}`;

	return `<button type="button" class="strip-go" aria-label="${escapeHtml(label)}"${by < 0 ? ' aria-disabled="true"' : ''} onclick="${list}.scrollBy({left:${by}*${list}.clientWidth})">${sign}</button>`;
}

/**
 * Renders a choice as one row of tabs, of which the first is chosen.
 *
 * @param {object} choice The choice.
 * @param {string} choice.name Name of its radio buttons, unique on the page. The `id` of each is the name and its number,
 *     counted from 1.
 * @param {string} choice.noun What one of them is, in lower case, such as `state`.
 * @param {string} choice.label What is chosen, for a screen reader.
 * @param {string[]} choice.tabs What stands on each tab, as HTML.
 * @returns {{ html: string, style: string }} The row, and the styles of this one, which go after `TABS_STYLE`.
 */
export function renderTabs({ name, noun, label, tabs }) {
	const said = `${noun[0].toUpperCase()}${noun.slice(1)}`;
	const items = tabs.map(
		(text, index) =>
			`<label><input class="sr" type="radio" name="${name}" id="${name}-${index + 1}" autocomplete="off"${index === 0 ? ' checked' : ''}>${text}</label>`,
	);
	const handler = escapeHtml(`(${onTabs})(event)`);
	const places = tabs.map(
		(_, index) =>
			`.strip:has(#${name}-${index + 1}:checked) .strip-at::before{content:"${said} ${index + 1} of ${tabs.length}"}`,
	);

	return {
		html: `<div class="strip"><p class="strip-at" aria-hidden="true"></p><fieldset><legend class="sr">${escapeHtml(label)}</legend><div class="strip-row">${renderGo(`Show earlier ${noun}s`, '‹', -STRIDE)}<div class="strip-list" onscroll="${handler}" onchange="${handler}">${items.join('')}</div>${renderGo(`Show more ${noun}s`, '›', STRIDE)}</div></fieldset></div>`,
		style: [scrollStyle(name, tabs.length), ...places].join('\n'),
	};
}
