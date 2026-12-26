// Lets a reader pick one part or one step of a comparison, which lights it in both diagrams, dims the rest, and shows
// what there is to know about it. One set of radio buttons holds the choice, so that it works from a keyboard.
import { escapeHtml, inlineCode } from './page.mjs';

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

/** Style of the buttons that pick a part or a step, and of what they light and show. */
export const FOCUS_STYLE = `
.focus{margin-top:12px;display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}
.focus .box[onclick]{cursor:pointer}
.focus .box[onclick]:hover .outline{stroke-width:2.5}
.focus:has(.pick:checked) .drawing :is(.box,.link,.words){opacity:.2}
.focus .drawing :is(.box,.link,.words){transition:opacity .15s}
.panel{position:sticky;bottom:0;z-index:1;display:grid;gap:10px;margin:0 -20px -16px;padding:12px 20px 14px;border-top:1px solid var(--line);border-radius:0 0 12px 12px;background:var(--card);box-shadow:0 -6px 14px -10px rgb(0 0 0/.35)}
.picks{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin:0;padding:0;border:0;min-width:0}
.picks legend{float:left;min-width:44px;padding:0;font-size:12px;font-weight:600;color:var(--muted)}
.picks label,.move{position:relative;padding:3px 10px;border:1px solid var(--line);border-radius:6px;background:var(--inset);font:600 13px/1.5 system-ui,sans-serif;color:var(--fg);cursor:pointer}
.picks label:hover,.move:hover{border-color:var(--accent)}
.picks label:has(:checked){border-color:var(--accent);background:var(--accent-bg);color:var(--accent)}
.picks label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.abouts{max-height:min(36vh,340px);overflow:auto}
.about{display:none;gap:8px;align-content:start}
.focus:has(.pick--none:checked) .about--none{display:grid}
.about h3{font-size:15px}
.versions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:8px 18px}
.about h4{margin:0 0 2px;font-size:12px;color:var(--muted)}
@keyframes flow{to{stroke-dashoffset:-24}}
@media (min-width:1100px){.focus{grid-template-columns:minmax(0,1fr) 370px}.panel{top:12px;bottom:auto;align-self:start;margin:0;padding:12px 14px;border:1px solid var(--line);border-radius:10px;box-shadow:none}.abouts{max-height:max(240px,calc(100vh - 230px))}}
@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
@media (max-width:600px){.panel{margin:0 -14px -13px;padding:10px 14px}.abouts{max-height:30vh}.picks{flex-wrap:nowrap;overflow-x:auto;padding:3px}.picks>*{flex:none}}
@media print{.focus{grid-template-columns:minmax(0,1fr)}.panel{position:static;box-shadow:none}.picks{display:none}.abouts{max-height:none;overflow:visible}.about{display:grid;margin-bottom:12px;break-inside:avoid}.about--none{display:none!important}.focus:has(.pick:checked) .drawing :is(.box,.link,.words){opacity:1!important}}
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
		`${chosen} .about--${index}{display:grid}`,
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

/** Finds the text about what is picked, which a screen reader announces when it changes. */
const ABOUTS = `.closest('.focus').querySelector('.abouts')`;

/** Returns a script that makes a screen reader announce the next pick in the comparison that holds `element`. */
const announce = (element) => `${element}${ABOUTS}.setAttribute('aria-live','polite')`;

/**
 * Returns a script that picks something in another comparison. That fires no change event, so the page does not scroll
 * there, and a screen reader does not announce it beside what the reader picked.
 */
function follow(follower, index = 'none') {
	return follower
		? `;var f=document.getElementById('${idOf(follower, index)}');f${ABOUTS}.setAttribute('aria-live','off');f.checked=true`
		: '';
}

/**
 * Renders a button that goes to a pick of another comparison.
 *
 * @param {string} view Name of that comparison.
 * @param {number} index Position of the pick.
 * @param {string} text Text of the button.
 * @returns {string} HTML.
 */
export function renderJump(view, index, text) {
	const handler = `var r=document.getElementById('${idOf(view, index)}');r.checked=true;r.focus({preventScroll:true});r.onchange()`;

	return `<button type="button" class="move" onclick="${escapeHtml(handler)}">${escapeHtml(text)}</button>`;
}

/**
 * Returns the attributes that make a box of the diagram pick its part, or let go of it when it is already picked.
 *
 * @param {string} view Name of the comparison.
 * @param {number} index Position of the part among the picks.
 * @param {string} [follower] Name of a comparison that lets go of what is picked in it.
 * @returns {string} Attributes, with a space before them.
 */
export function pickOnClick(view, index, follower) {
	const handler = `var r=document.getElementById('${idOf(view, index)}');${announce('r')};(r.checked?document.getElementById('${idOf(view, 'none')}'):r).checked=true${follow(follower)}`;

	return ` onclick="${escapeHtml(handler)}"`;
}

/** Renders a button that goes to the step before or after the current one, and to the first when there is none. */
function moveButton(text, by) {
	const handler = `var s=Array.from(this.closest('.focus').querySelectorAll('.pick--step')),i=s.findIndex(function(r){return r.checked});n=s[Math.max(0,Math.min(s.length-1,i+${by}))];n.checked=true;n.onchange()`;

	return `<button type="button" class="move" onclick="${escapeHtml(handler)}">${text}</button>`;
}

/** Returns the box of a part, or an arrow of a step, on the side that has it. */
function placeOf({ picked, edges }) {
	const [side, lit] = Object.entries(edges).findLast(([, list]) => list.length > 0) ?? [];

	return picked ? `.n${picked[0]}` : `.shot--${side} .link.e${lit[0].index}`;
}

/** Renders the button of one pick, which brings its place in the diagram into view. */
function renderPick(view, pick, index, follower) {
	const { type, name, title } = pick;
	const handler = `${announce('this')};this.closest('.focus').querySelector('${placeOf(pick)}').scrollIntoView({block:'center'})${follow(follower, pick.follows)}`;

	return `<label${title ? ` title="${escapeHtml(title)}"` : ''}><input class="sr pick pick--${type}" type="radio" name="${view}" id="${idOf(view, index)}" value="${index}" autocomplete="off" onchange="${escapeHtml(handler)}"${title ? ` aria-label="${escapeHtml(title)}"` : ''}>${escapeHtml(name)}</label>`;
}

/**
 * Renders a comparison with what can be picked in it.
 *
 * @param {string} view Name of the comparison.
 * @param {Pick[]} picks What can be picked.
 * @param {string} comparison The two diagrams, as HTML.
 * @param {string} [follower] Name of a comparison that moves along with this one.
 * @returns {string} HTML.
 */
export function renderFocus(view, picks, comparison, follower) {
	const buttonsOf = (type) =>
		picks.map((pick, index) => (pick.type === type ? renderPick(view, pick, index, follower) : '')).join('');
	const abouts = picks.map(({ html }, index) => `<div class="about about--${index}">${html}</div>`);
	const steps = picks.filter(({ type }) => type === 'step').length;
	const none = `<label><input class="sr pick--none" type="radio" name="${view}" id="${idOf(view, 'none')}" value="none" autocomplete="off" checked onchange="${escapeHtml(`${announce('this')}${follow(follower)}`)}">All</label>`;

	return `<div class="focus">${comparison}<div class="panel"><fieldset class="picks"><legend>Walk</legend>${moveButton('‹ Back', -1)}${moveButton('Next ›', 1)}${buttonsOf('step')}</fieldset><fieldset class="picks"><legend>Parts</legend>${none}${buttonsOf('part')}</fieldset><div class="abouts" aria-live="polite" tabindex="0" role="group" aria-label="What is picked"><p class="about about--none muted">Press Next to follow it in ${steps} steps, or select a part, here or in the diagram, to see what changes there and why.</p>${abouts.join('')}</div></div></div>`;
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
