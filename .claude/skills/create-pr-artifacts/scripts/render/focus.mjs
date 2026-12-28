// Lets a reader pick one part or one step of a comparison, which lights it in both diagrams, dims the rest, and shows
// what there is to know about it. One set of radio buttons holds the choice, so that it works from a keyboard.
import { NAMES_HEIGHT } from './compare.mjs';
import { escapeHtml, inlineCode } from './page.mjs';
import { BAR_HEIGHT } from './viewer.mjs';

/**
 * Something to pick.
 *
 * @typedef {object} Pick
 * @property {'part' | 'step'} type What it is.
 * @property {string} name Text of its button.
 * @property {string} [title] What the button stands for, where its text does not say so.
 * @property {number[]} nodes Boxes to light, by position.
 * @property {number[]} [picked] Boxes to outline, by position.
 * @property {Record<'before' | 'after', { index: number, reversed?: boolean }[]>} edges Arrows to light on each side,
 *     and whether the step goes against the arrow.
 * @property {number} [follows] Position of the pick of another comparison that belongs to it. Without one, that
 *     comparison lets go of what is picked in it.
 * @property {string} html What to show about it.
 */

/** Height in pixels of what is on screen with a diagram, beside the text about a pick, where that is under the diagram. */
const AROUND_FRAME = BAR_HEIGHT + 190;

/** The least height in pixels of the text about a pick, where that is beside the diagram. */
const LEAST_TEXT = 340;

/**
 * Style of the buttons that pick a part or a step, and of what they light and show. A diagram scrolls in a frame that
 * fits on the screen. Under it, every text takes the height of the longest one, and beside it, that of the diagram, so
 * that a pick moves nothing else.
 */
export const FOCUS_STYLE = `
.focus{--about:min(30vh,300px);display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}
.focus .compare-view{max-height:max(200px,calc(100vh - ${AROUND_FRAME}px - var(--about)));overflow:auto}
.focus .box[onclick]{cursor:pointer}
.focus .box[onclick]:hover .outline{stroke-width:2.5}
.focus:has(.pick:checked) .drawing :is(.box,.link,.words){opacity:.2}
.focus .drawing :is(.box,.link,.words){transition:opacity .15s}
.panel{position:sticky;bottom:0;z-index:1;display:grid;gap:10px;margin:0 -20px 12px;padding:12px 20px 14px;border-top:1px solid var(--line);border-radius:0 0 12px 12px;background:var(--card);box-shadow:0 -6px 14px -10px rgb(0 0 0/.35)}
.picks{display:flex;gap:5px;align-items:center;margin:0;padding:3px;border:0;min-width:0;overflow-x:auto;scrollbar-width:thin}
.picks>*{flex:none}
.picks legend{float:left;min-width:44px;padding:0;font-size:12px;font-weight:600;color:var(--muted)}
.moves{position:sticky;left:-3px;z-index:1;display:flex;gap:5px;padding-right:5px;background:var(--card)}
.picks label,.move{position:relative;padding:3px 10px;border:1px solid var(--line);border-radius:6px;background:var(--inset);font:600 13px/1.5 system-ui,sans-serif;color:var(--fg);cursor:pointer}
.picks label:hover,.move:hover{border-color:var(--accent)}
.picks label:has(:checked){border-color:var(--accent);background:var(--accent-bg);color:var(--accent)}
.picks label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.abouts{display:grid;grid-template-columns:minmax(0,1fr)}
.about{grid-area:1/1;display:grid;gap:8px;align-content:start;max-height:var(--about);overflow:auto;visibility:hidden}
.focus:has(.pick--none:checked) .about--none{visibility:visible}
.about h3{font-size:15px}
.versions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:8px 18px}
.about h4{margin:0 0 2px;font-size:12px;color:var(--muted)}
@keyframes flow{to{stroke-dashoffset:-24}}
@media (min-width:1100px){.focus{--about:none;grid-template-columns:minmax(0,1fr) 370px;align-items:stretch}.focus .compare-view{max-height:max(300px,calc(100vh - ${BAR_HEIGHT + 75}px))}.panel{position:static;grid-template-rows:auto auto minmax(0,1fr);margin:0;padding:12px 14px;border:1px solid var(--line);border-radius:10px;box-shadow:none}.picks{flex-wrap:wrap;overflow:visible}.moves{position:static}.abouts{grid-template-rows:minmax(0,1fr);min-height:${LEAST_TEXT}px;contain:size}}
@media (prefers-reduced-motion:no-preference){html,.focus .compare-view{scroll-behavior:smooth}}
@media (max-width:600px){.panel{margin:0 -14px 12px;padding:10px 14px}}
@media print{.focus{grid-template-columns:minmax(0,1fr)}.abouts{contain:none}.focus .compare-view{max-height:none}.panel{position:static;box-shadow:none}.picks{display:none}.about{grid-area:auto;max-height:none;overflow:visible;visibility:visible;margin-bottom:12px;break-inside:avoid}.about--none{display:none}.focus:has(.pick:checked) .drawing :is(.box,.link,.words){opacity:1!important}}
`;

/** Returns the `id` of the button of a pick. */
const idOf = (view, index) => `${view}-${index}`;

/** Returns the styles that light one pick and show what there is to know about it. */
function styleOf(view, { nodes, picked = [], edges }, index) {
	const chosen = `.focus:has(#${idOf(view, index)}:checked)`;
	const boxes = nodes.map((node) => `.n${node}`);
	const arrows = Object.entries(edges).flatMap(([side, list]) =>
		list.map(({ index: edge }) => `.shot--${side} .e${edge}`),
	);
	const rules = [
		`${chosen} .about--${index}{visibility:visible}`,
		`${chosen} :is(${[...boxes, ...arrows].join(',')}){opacity:1}`,
		...picked.map((node) => `${chosen} .n${node} .outline{stroke-width:3}`),
	];

	return rules.join('\n');
}

/** Returns the styles that make a step's arrows move the way the step goes. */
function motionOf(view, { edges }, index) {
	return Object.entries(edges).flatMap(([side, list]) =>
		list.map(({ index: edge, reversed }) => {
			const arrow = `.focus:has(#${idOf(view, index)}:checked) .shot--${side} .link.e${edge}`;

			return `${arrow}{stroke:var(--accent);stroke-width:3;stroke-dasharray:7 5}\n@media (prefers-reduced-motion:no-preference){${arrow}{animation:flow .9s linear infinite${reversed ? ' reverse' : ''}}}`;
		}),
	);
}

/**
 * Returns the styles of the picks of one comparison.
 *
 * @param {string} view Name of the comparison, unique on the page.
 * @param {Pick[]} picks What can be picked.
 * @returns {string} CSS.
 */
export function focusStyle(view, picks) {
	return picks
		.flatMap((pick, index) => [
			styleOf(view, pick, index),
			...(pick.type === 'step' ? motionOf(view, pick, index) : []),
		])
		.join('\n');
}

/**
 * Runs in the page when something is picked: shows the place of the pick by scrolling the frame of its diagram alone, and
 * never the page. It does the same in the comparison that follows this one, where a screen reader announces nothing.
 */
function onPick(event) {
	const radio = event.target;

	if (radio.type !== 'radio') {
		return;
	}

	const show = (picked, live) => {
		const focus = picked.closest('.focus');
		const { place } = picked.dataset;
		const row = picked.closest('.picks');
		const button = picked.parentElement.getBoundingClientRect();
		const { left, width } = row.getBoundingClientRect();

		row.scrollLeft += button.left + button.width / 2 - left - width / 2;
		focus.querySelector('.abouts').setAttribute('aria-live', live);
		picked.checked = true;

		if (!place) {
			return;
		}

		// Of a part that is on both sides, the one after the change is the last.
		const target = [...focus.querySelectorAll(place)].at(-1);
		const box = target.getBoundingClientRect();
		const view = target.closest('.compare-view');
		const frame = view.getBoundingClientRect();
		const names = Number(focus.dataset.names);
		const top = frame.top + names;

		if (box.top < top || box.bottom > frame.bottom) {
			view.scrollTop += (box.top + box.bottom - top - frame.bottom) / 2;
		}

		if (box.left < frame.left || box.right > frame.right) {
			view.scrollLeft += (box.left + box.right - frame.left - frame.right) / 2;
		}
	};
	const { follower } = radio.closest('.focus').dataset;

	show(radio, 'polite');

	if (follower) {
		show(document.getElementById(`${follower}-${radio.dataset.follows ?? 'none'}`), 'off');
	}
}

/** Returns a script that picks the radio button in the variable `r`. */
const PICK = `r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}))`;

/**
 * Renders a button that goes to a pick of another comparison.
 *
 * @param {string} view Name of that comparison.
 * @param {number} index Position of the pick.
 * @param {string} text Text of the button.
 * @returns {string} HTML.
 */
export function renderJump(view, index, text) {
	const handler = `var r=document.getElementById('${idOf(view, index)}');r.focus({preventScroll:true});${PICK};r.closest('.viewer').scrollIntoView()`;

	return `<button type="button" class="move" onclick="${escapeHtml(handler)}">${escapeHtml(text)}</button>`;
}

/**
 * Returns the attributes that make a box of the diagram pick its part, or let go of it when it is already picked.
 *
 * @param {string} view Name of the comparison.
 * @param {number} index Position of the part among the picks.
 * @returns {string} Attributes, with a space before them.
 */
export function pickOnClick(view, index) {
	const handler = `var r=document.getElementById('${idOf(view, index)}');if(r.checked)r=document.getElementById('${idOf(view, 'none')}');${PICK}`;

	return ` onclick="${escapeHtml(handler)}"`;
}

/** Renders a button that goes to the step before or after the current one, and to the first when there is none. */
function moveButton(text, by) {
	const handler = `var s=Array.from(this.closest('.focus').querySelectorAll('.pick--step')),i=s.findIndex(function(r){return r.checked});r=s[Math.max(0,Math.min(s.length-1,i+${by}))];${PICK}`;

	return `<button type="button" class="move" onclick="${escapeHtml(handler)}">${text}</button>`;
}

/** Returns the box of a part, or an arrow of a step, on the side that has it. */
function placeOf({ picked, edges }) {
	const [side, lit] = Object.entries(edges).findLast(([, list]) => list.length > 0) ?? [];

	return picked ? `.n${picked[0]}` : `.shot--${side} .link.e${lit[0].index}`;
}

/** Renders the button of one pick, with its place in the diagram and the pick that follows it. */
function renderPick(view, pick, index) {
	const { type, name, title, follows } = pick;

	return `<label${title ? ` title="${escapeHtml(title)}"` : ''}><input class="sr pick pick--${type}" type="radio" name="${view}" id="${idOf(view, index)}" value="${index}" autocomplete="off" data-place="${placeOf(pick)}"${follows === undefined ? '' : ` data-follows="${follows}"`}${title ? ` aria-label="${escapeHtml(title)}"` : ''}>${escapeHtml(name)}</label>`;
}

/**
 * Renders a comparison with what can be picked in it.
 *
 * @param {string} view Name of the comparison.
 * @param {Pick[]} picks What can be picked.
 * @param {string} comparison The two diagrams, as HTML.
 * @param {{ follower?: string, start?: string }} [options] Name of a comparison that moves along with this one, and what
 *     to show, as HTML, while nothing is picked.
 * @returns {string} HTML.
 */
export function renderFocus(view, picks, comparison, { follower, start = '' } = {}) {
	const buttonsOf = (type) =>
		picks.map((pick, index) => (pick.type === type ? renderPick(view, pick, index) : '')).join('');
	const abouts = picks.map(({ html }, index) => `<div class="about about--${index}" tabindex="0">${html}</div>`);
	const steps = picks.filter(({ type }) => type === 'step').length;
	const none = `<label><input class="sr pick--none" type="radio" name="${view}" id="${idOf(view, 'none')}" value="none" autocomplete="off" checked>All</label>`;

	return `<div class="focus" data-names="${NAMES_HEIGHT}"${follower ? ` data-follower="${follower}"` : ''} onchange="${escapeHtml(`(${onPick})(event)`)}">${comparison}<div class="panel"><fieldset class="picks"><legend>Walk</legend><span class="moves">${moveButton('‹ Back', -1)}${moveButton('Next ›', 1)}</span>${buttonsOf('step')}</fieldset><fieldset class="picks"><legend>Parts</legend>${none}${buttonsOf('part')}</fieldset><div class="abouts" aria-live="polite" role="group" aria-label="What is picked"><div class="about about--none">${start}<p class="muted">Press Next to follow it in ${steps} steps, or select a part, here or in the diagram, to see more about it.</p></div>${abouts.join('')}</div></div></div>`;
}

/**
 * Renders what there is before and after the change side by side, once when it is the same.
 *
 * @param {string} before HTML of the side before.
 * @param {string} after HTML of the side after.
 * @returns {string} HTML.
 */
export function renderBothSides(before, after) {
	const part = (name, html) => `<div><h4>${name}</h4>${html}</div>`;

	return `<div class="versions">${before === after ? part('Same before and after', after) : part('Before', before) + part('After', after)}</div>`;
}

/**
 * Renders what is true before and after the change, once when it is the same.
 *
 * @param {string} before Text before.
 * @param {string} after Text after.
 * @returns {string} HTML.
 */
export function renderVersions(before, after) {
	const [older, newer] = [before, after].map((text) => `<p>${inlineCode(text)}</p>`);

	return renderBothSides(older, newer);
}
