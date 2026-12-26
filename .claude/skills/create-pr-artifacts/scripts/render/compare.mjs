// Shows two pictures of the same size in one place, with a curtain to drag, side by side, or faded over each
// other. The curtain, the fade, and their inline handlers are adapted from GitHub's visual-diff-report recipe,
// whose source and licence are in ../vendor/visual-diff-report.
import { escapeHtml } from './page.mjs';

/** Half the width in which the curtain's line can be grabbed, in pixels. */
const REACH = 22;

const MODES = { curtain: 'Curtain', split: 'Split', onion: 'Onion skin' };

const THUMB = `appearance:none;box-sizing:border-box;width:${REACH * 2}px;height:100%;border:0;border-radius:0;background:none;pointer-events:auto;cursor:ew-resize;touch-action:pan-y`;

const STYLE = `
.choices{display:inline-flex;gap:2px;margin:0;padding:2px;border:1px solid var(--line);border-radius:8px;background:var(--inset)}
.choices label{position:relative;padding:4px 12px;border:1px solid transparent;border-radius:6px;font-size:13px;font-weight:600;color:var(--muted);cursor:pointer}
.choices label:has(:checked){background:var(--card);border-color:var(--muted);color:var(--fg)}
.choices label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.compare{container-type:inline-size;--split:50%;--fade:50%;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--inset)}
.compare-view{overflow-x:auto}
.panes{display:grid;grid-template:"before-name after-name" auto "picture picture" auto/minmax(min-content,1fr) minmax(min-content,1fr)}
.side-name{padding:5px 12px;border-bottom:1px solid var(--line);font-size:12px;font-weight:600}
.side-name--before{grid-area:before-name;color:var(--accent)}
.side-name--after{grid-area:after-name;color:var(--green);text-align:right}
.shot,.pins,.handle{grid-area:picture;min-width:0}
.shot{background:var(--card)}
.shot--after{clip-path:inset(0 0 0 var(--split))}
.shot img{display:block;width:100%;height:auto}
.pins,.handle{position:relative;pointer-events:none}
.handle{overflow:hidden}
.line{position:absolute;inset-block:0;left:var(--split);width:2px;margin-left:-1px;background:var(--accent);box-shadow:0 0 0 1px var(--card)}
.knob{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);display:grid;place-items:center;width:36px;height:36px;border:2px solid var(--accent);border-radius:50%;background:var(--card);color:var(--accent);font:700 17px/1 system-ui,sans-serif;letter-spacing:2px;text-indent:2px;box-shadow:0 2px 6px rgb(0 0 0/.3)}
.handle:has(:hover,:active) .knob{background:var(--accent);color:var(--card)}
.grab{appearance:none;position:absolute;top:0;left:-${REACH}px;width:calc(100% + ${REACH * 2}px);height:100%;margin:0;background:none;pointer-events:none}
.grab::-webkit-slider-runnable-track{height:100%;background:none}
.grab::-webkit-slider-thumb{-webkit-appearance:none;${THUMB}}
.grab::-moz-range-track{height:100%;background:none}
.grab::-moz-range-thumb{${THUMB}}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:7px 12px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
.bar input{flex:1 1 110px;min-width:0;margin:0;cursor:ew-resize}
.bar button{font:inherit;font-weight:600;color:var(--fg);background:var(--card);border:1px solid var(--line);border-radius:6px;padding:3px 9px;cursor:pointer}
.bar button:hover{border-color:var(--accent)}
.bar--fade{display:none}
main:has([name=mode][value=split]:checked) :is(.handle,.bar){display:none}
main:has([name=mode][value=split]:checked) .panes{grid-template-areas:"before-name after-name" "before after";column-gap:12px}
main:has([name=mode][value=split]:checked) .side-name--after{text-align:left}
main:has([name=mode][value=split]:checked) .shot--before{grid-area:before}
main:has([name=mode][value=split]:checked) :is(.shot--after,.pins){grid-area:after;clip-path:none}
main:has([name=mode][value=onion]:checked) :is(.handle,.bar--wipe){display:none}
main:has([name=mode][value=onion]:checked) .bar--fade{display:flex}
main:has([name=mode][value=onion]:checked) .shot--after{clip-path:none;opacity:var(--fade)}
`;

/**
 * Returns the styles that put one picture of a split above the other where there is no room for both.
 *
 * @param {number} stackBelow Width of the comparison in pixels under which they stack.
 * @param {string} [scope] Selector of what the comparison is in. By default, that is any on the page.
 * @returns {string} CSS.
 */
export function stackStyle(stackBelow, scope = '') {
	return `@container (max-width:${stackBelow}px){main:has([name=mode][value=split]:checked) ${scope} .panes{grid-template:"before-name" auto "before" auto "after-name" auto "after" auto/minmax(min-content,1fr)}}\n`;
}

/**
 * Returns the styles of a page with comparisons.
 *
 * @returns {string} CSS.
 */
export const compareStyle = () => STYLE + stackStyle(560);

/** Returns an inline handler that moves a comparison to `value`, a script expression from 0 to 100. */
function moveTo(property, control, value) {
	return escapeHtml(
		`var c=this.closest('.compare'),v=${value};c.style.setProperty('${property}',v+'%');c.querySelectorAll('.${control}').forEach(function(i){if(i!==this)i.value=v},this)`,
	);
}

/** Renders the slider under a comparison, with a button for each end and the middle. */
function renderBar(control, property, label, stops) {
	const buttons = stops.map(
		([name, value]) =>
			`<button type="button" onclick="${moveTo(property, control, value)}">${escapeHtml(name)}</button>`,
	);

	return `<div class="bar bar--${control}"><input class="${control}" type="range" value="50" autocomplete="off" aria-label="${escapeHtml(label)}" oninput="${moveTo(property, control, 'this.value')}">${buttons.join('')}</div>`;
}

/**
 * Renders a row of options of which one is chosen.
 *
 * @param {string} name Name the page's styles refer to the choice by.
 * @param {string} label What is chosen, for a screen reader.
 * @param {Record<string, string>} options Text of each option by its value.
 * @param {string} [chosen] Value chosen at first. By default the first one.
 * @returns {string} HTML.
 */
export function renderChoices(name, label, options, chosen = Object.keys(options)[0]) {
	const items = Object.entries(options).map(
		([value, text]) =>
			`<label><input class="sr" type="radio" name="${name}" value="${value}" autocomplete="off"${value === chosen ? ' checked' : ''}>${escapeHtml(text)}</label>`,
	);

	return `<fieldset class="choices"><legend class="sr">${escapeHtml(label)}</legend>${items.join('')}</fieldset>`;
}

/**
 * Renders the choice of how every comparison on the page is shown.
 *
 * @param {'curtain' | 'split' | 'onion'} [chosen] The way chosen at first.
 * @returns {string} HTML.
 */
export function renderModes(chosen) {
	return renderChoices('mode', 'How to compare', MODES, chosen);
}

/**
 * Renders one comparison. Both pictures must have the same size.
 *
 * @param {object} content
 * @param {string} content.label What is compared, for a screen reader.
 * @param {Record<'before' | 'after', { name: string, picture: string }>} content.sides Name of each side as
 *     text, and its picture as HTML.
 * @param {string} [content.pins] HTML drawn over the pictures, placed in percent.
 * @param {boolean} [content.scrolls] Whether the pictures can be wider than the page.
 * @returns {string} HTML.
 */
export function renderComparison({ label, sides: { before, after }, pins = '', scrolls = false }) {
	const name = escapeHtml(label);
	const grab = `<input class="wipe grab" type="range" step="0.1" value="50" autocomplete="off" tabindex="-1" aria-hidden="true" oninput="${moveTo('--split', 'wipe', 'this.value')}">`;
	const wipe = renderBar('wipe', '--split', 'How much of before is shown', [
		['Before', 100],
		['Half', 50],
		['After', 0],
	]);
	const fade = renderBar('fade', '--fade', 'How strongly after is shown', [
		['Before', 0],
		['Half', 50],
		['After', 100],
	]);

	return `<div class="compare" role="group" aria-label="${name}"><div class="compare-view"${scrolls ? ` tabindex="0" role="group" aria-label="${name}, pictures"` : ''}><div class="panes"><p class="side-name side-name--before">${escapeHtml(before.name)}</p><p class="side-name side-name--after">${escapeHtml(after.name)}</p><div class="shot shot--before">${before.picture}</div><div class="shot shot--after">${after.picture}</div><div class="handle"><span class="line"><span class="knob" aria-hidden="true">‹›</span></span>${grab}</div>${pins ? `<div class="pins">${pins}</div>` : ''}</div></div>${wipe}${fade}</div>`;
}
