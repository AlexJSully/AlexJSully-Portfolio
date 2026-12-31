// Shows two pictures of the same size in one place, with a curtain to drag, side by side, or faded over each
// other. The curtain, the fade, and their inline handlers are adapted from GitHub's visual-diff-report recipe,
// whose source and licence are in ../vendor/visual-diff-report.
import { escapeHtml } from '../text/html.mjs';
import { VIEWER_STYLE } from './viewer.mjs';

/** Half the width in which the curtain's line can be grabbed, in pixels. */
const REACH = 22;

/** Height of the row with the names of both sides in pixels. */
export const NAMES_HEIGHT = 30;

/** Where the curtain and the fade stand at first, in percent. */
const MIDDLE = 50;

const MODES = { curtain: 'Curtain', split: 'Split', onion: 'Onion' };

/** What the page of a phone has no room for in the name of a way to compare. */
const MORE_NAMES = { onion: '<span class="wide"> skin</span>' };

/** The class of a comparison that never puts one side over the other. */
const APART = 'compare--apart';

/** Selects the viewer in which a way to compare is chosen, or which has only that one. */
const shownAs = (mode) => {
	const chosen = `:has([name^=mode][value=${mode}]:checked)`;

	return `.viewer${mode === 'split' ? `:is(${chosen},:has(.${APART}))` : chosen}`;
};

/** Height in pixels of the row that says that there is more below. */
const MORE_HEIGHT = 26;

const THUMB = `appearance:none;box-sizing:border-box;width:${REACH * 2}px;height:100%;border:0;border-radius:0;background:none;pointer-events:auto;cursor:ew-resize;touch-action:pan-y`;

/** Style of a choice between a few options, of which one holds. */
const CHOICES_STYLE = `
.choices{display:inline-flex;gap:2px;margin:0;padding:2px;border:1px solid var(--edge);border-radius:8px;background:var(--inset)}
.choices label{position:relative;padding:4px 12px;border:1px solid transparent;border-radius:6px;font-size:13px;font-weight:600;color:var(--muted);cursor:pointer}
.choices label:hover{border-color:var(--edge);color:var(--fg)}
.choices label:active{background:var(--accent-bg)}
.choices label:has(:checked){background:var(--card);border-color:var(--muted);color:var(--fg)}
.choices label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
@media (max-width:600px){.choices label{padding-inline:5px;font-size:13px}.choices .wide{display:none}}
`;

const STYLE = `
.compare{display:flex;flex-direction:column;container-type:inline-size;--split:${MIDDLE}%;--fade:${MIDDLE}%;border:1px solid var(--line);border-radius:10px;overflow:hidden;isolation:isolate;background:var(--inset)}
.compare-view{flex:1 0 auto;overflow-x:auto}
.panes{display:grid;min-height:100%;grid-template:"before-name after-name" ${NAMES_HEIGHT}px "picture picture" auto/minmax(min-content,1fr) minmax(min-content,1fr)}
.side-name{position:sticky;top:0;z-index:2;align-self:start;box-sizing:border-box;margin:0;height:${NAMES_HEIGHT}px;padding:5px 12px;overflow:clip;white-space:nowrap;border-bottom:1px solid var(--line);background:var(--inset);font-size:13px;font-weight:600}
.side-name span{position:sticky;inset-inline:12px}
.side-name--before{grid-area:before-name-start/before-name-start/picture-end/before-name-end}
.side-name--after{grid-area:after-name-start/after-name-start/picture-end/after-name-end;text-align:right}
.cue{display:none;grid-area:before-name-start/before-name-start/cue-end/cue-end;align-self:end;position:sticky;bottom:0;z-index:2;margin:0;padding:3px 12px;border-block:1px solid var(--line);background:var(--inset);color:var(--muted);font-size:13px;font-weight:600}
.cue span,.more span{position:sticky;inset-inline:12px}
.more{display:var(--more,none);position:sticky;bottom:0;z-index:2;box-sizing:border-box;height:${MORE_HEIGHT}px;margin:-${MORE_HEIGHT}px 0 0;padding:2px 12px;border-top:1px solid var(--line);background:var(--inset);color:var(--muted);font-size:13px;font-weight:600}
.ended>.more,.viewer[style*="--zoom"] .more{display:none}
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
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:7px 12px;border-top:1px solid var(--line);font-size:13px;color:var(--muted)}
.bar input{flex:1 1 110px;min-width:0;margin:0;cursor:ew-resize}
.bar button{font:inherit;font-weight:600;color:var(--fg);background:var(--card);border:1px solid var(--edge);border-radius:6px;padding:3px 9px;cursor:pointer}
.bar button:hover{border-color:var(--accent);background:var(--accent-bg)}
.bar button:is(:active,[aria-pressed=true]){background:var(--accent-bg)}
.bar button[aria-pressed=true]{border-color:var(--accent)}
.bar--fade{display:none}
@media (forced-colors:active){.line{background:Highlight}}
${shownAs('split')} :is(.handle,.bar){display:none}
${shownAs('split')} .panes{grid-template-areas:"before-name after-name" "before after";column-gap:12px}
${shownAs('split')} .side-name--before{grid-row-end:before-end}
${shownAs('split')} .side-name--after{grid-row-end:after-end;text-align:left}
${shownAs('split')} .shot--before{grid-area:before}
${shownAs('split')} :is(.shot--after,.pins){grid-area:after;clip-path:none}
${shownAs('onion')} :is(.handle,.bar--wipe){display:none}
${shownAs('onion')} .bar--fade{display:flex}
${shownAs('onion')} .shot--after{clip-path:none;opacity:var(--fade)}
`;

/**
 * Returns the styles that put one picture of a split above the other where there is no room for both. While the first one is
 * in view, a row at the bottom of a comparison that scrolls says that the other is under it.
 *
 * @param {number} stackBelow Width of the comparison in pixels under which they stack.
 * @param {string} [scope] Selector, without a space, that the viewer of the comparison matches. By default, any does.
 * @returns {string} CSS.
 */
export function stackStyle(stackBelow, scope = '') {
	return `@container (max-width:${stackBelow}px){${shownAs('split')}${scope} .panes{align-content:start;grid-template:"before-name" ${NAMES_HEIGHT}px "before" auto "cue" auto "after-name" ${NAMES_HEIGHT}px "after" auto/minmax(min-content,1fr)}${shownAs('split')}${scope} .cue{display:block}}
`;
}

/**
 * Returns the styles of a page with comparisons.
 *
 * @returns {string} CSS.
 */
export const compareStyle = () => VIEWER_STYLE + CHOICES_STYLE + STYLE + stackStyle(560);

/**
 * Returns an inline handler that moves a comparison to `value`, a script expression from 0 to 100, says in words how much of
 * each side is shown, and marks the button that stands for it.
 */
function moveTo(property, control, value) {
	const shares = control === 'wipe' ? 'r,100-r' : '100-r,r';

	return escapeHtml(
		`var c=this.closest('.compare'),v=${value},r=Math.round(v),s=[${shares}];c.style.setProperty('${property}',v+'%');c.querySelectorAll('.${control}').forEach(function(i){if(i!==this)i.value=v;i.setAttribute('aria-valuetext',s[0]+'% before, '+s[1]+'% after')},this);c.querySelectorAll('.bar--${control} button').forEach(function(b){b.setAttribute('aria-pressed',String(b.value==v))})`,
	);
}

/** Renders the slider under a comparison, with a button for each end and the middle. */
function renderBar(control, property, label, stops) {
	const buttons = stops.map(
		([name, value]) =>
			`<button type="button" value="${value}" aria-pressed="${value === MIDDLE}" onclick="${moveTo(property, control, value)}">${escapeHtml(name)}</button>`,
	);

	return `<div class="bar bar--${control}"><input class="${control}" type="range" value="${MIDDLE}" autocomplete="off" aria-label="${escapeHtml(label)}" aria-valuetext="${MIDDLE}% before, ${MIDDLE}% after" oninput="${moveTo(property, control, 'this.value')}">${buttons.join('')}</div>`;
}

/**
 * Renders a row of options of which one is chosen.
 *
 * @param {string} name Name the page's styles refer to the choice by.
 * @param {string} label What is chosen, for a screen reader.
 * @param {Record<string, string>} options Text of each option by its value.
 * @param {string} [chosen] Value chosen at first. By default the first one.
 * @param {Record<string, string>} [notes] HTML after the text of an option, by its value.
 * @returns {string} HTML.
 */
export function renderChoices(name, label, options, chosen = Object.keys(options)[0], notes = {}) {
	const items = Object.entries(options).map(
		([value, text]) =>
			`<label><input class="sr" type="radio" name="${name}" value="${value}" autocomplete="off"${value === chosen ? ' checked' : ''}>${escapeHtml(text)}${notes[value] ?? ''}</label>`,
	);

	return `<fieldset class="choices"><legend class="sr">${escapeHtml(label)}</legend>${items.join('')}</fieldset>`;
}

/**
 * Renders the choice of how the comparisons in one viewer are shown.
 *
 * @param {string} view Name of the viewer, unique on the page.
 * @param {'curtain' | 'split' | 'onion'} [chosen] The way chosen at first.
 * @param {string} [split] What the split is called, where both sides never stand beside each other.
 * @returns {string} HTML.
 */
export function renderModes(view, chosen, split = MODES.split) {
	return renderChoices(`mode-${view}`, 'How to compare', { ...MODES, split }, chosen, MORE_NAMES);
}

/**
 * Renders one comparison. Both pictures must have the same size.
 *
 * @param {object} content
 * @param {string} content.label What is compared, for a screen reader.
 * @param {Record<'before' | 'after', { name: string, picture: string }>} content.sides Name of each side as
 *     text, and its picture as HTML.
 * @param {string} [content.pins] HTML drawn over the pictures, placed in percent.
 * @param {boolean} [content.scrolls] Whether the pictures are drawings that scroll in a frame. One never lies over the other.
 * @returns {string} HTML.
 */
export function renderComparison({ label, sides: { before, after }, pins = '', scrolls = false }) {
	const name = escapeHtml(label);
	const inView = `${name}, pictures`;
	const grab = `<input class="wipe grab" type="range" step="0.1" value="${MIDDLE}" autocomplete="off" tabindex="-1" aria-hidden="true" oninput="${moveTo('--split', 'wipe', 'this.value')}">`;
	const wipe = renderBar('wipe', '--split', 'How much of before is shown', [
		['Before', 100],
		['Half', MIDDLE],
		['After', 0],
	]);
	const fade = renderBar('fade', '--fade', 'How strongly after is shown', [
		['Before', 0],
		['Half', MIDDLE],
		['After', 100],
	]);

	const handle = `<div class="handle"><span class="line"><span class="knob" aria-hidden="true">‹›</span></span>${grab}</div>`;
	const onScroll = "this.classList.toggle('ended',this.scrollTop+this.clientHeight>this.scrollHeight-2)";
	const [frame, cue, over, under, end] = scrolls
		? [
				` tabindex="0" role="group" aria-label="${inView}" onscroll="${onScroll}"`,
				'<p class="cue" aria-hidden="true"><span>After is below ↓</span></p>',
				'',
				'',
				'<p class="more" aria-hidden="true"><span>More below ↓</span></p>',
			]
		: ['', '', handle, wipe + fade, ''];

	return `<div class="compare${scrolls ? ` ${APART}` : ''}" role="group" aria-label="${name}"><div class="compare-view"${frame}><div class="panes"><p class="side-name side-name--before"><span>${escapeHtml(before.name)}</span></p><p class="side-name side-name--after"><span>${escapeHtml(after.name)}</span></p>${cue}<div class="shot shot--before">${before.picture}</div><div class="shot shot--after">${after.picture}</div>${over}${pins ? `<div class="pins">${pins}</div>` : ''}</div>${end}</div>${under}</div>`;
}
