// Lets a reader pick one part or one step of a comparison, which lights it in both diagrams, turns the rest grey, and shows
// what there is to know about it. One set of radio buttons holds the choice, so that it works from a keyboard.
import { NAMES_HEIGHT } from '../parts/compare.mjs';
import { BAR_HEIGHT } from '../parts/viewer.mjs';
import { LEAST_TOUCH, escapeHtml, inlineCode, plural } from '../text/html.mjs';

/**
 * Something to pick.
 *
 * @typedef {object} Pick
 * @property {'part' | 'step'} type What it is.
 * @property {string} name Text of its button.
 * @property {number[]} nodes Boxes to light, by position.
 * @property {number[]} [picked] Boxes to outline, by position.
 * @property {Record<'before' | 'after', { index: number, reversed?: boolean }[]>} edges Arrows to light on each side,
 *     and whether the step goes against the arrow.
 * @property {number} [follows] Position of the pick of another comparison that belongs to it. Without one, that
 *     comparison lets go of what is picked in it.
 * @property {string} html What to show about it.
 */

/** The colours of a drawing that say something, and the backgrounds behind them. */
const INKS = ['fg', 'muted', 'accent', 'new', 'changed', 'removed'];
const BACKGROUNDS = ['new-bg', 'changed-bg', 'removed-bg'];

/** Makes a part of a drawing grey, and still possible to read. */
export const QUIET = [
	...INKS.map((name) => `--${name}:var(--quiet)`),
	...BACKGROUNDS.map((name) => `--${name}:var(--card)`),
].join(';');

/** Gives a part of a drawing its colours again, over `QUIET`. */
const LIT = [...INKS, ...BACKGROUNDS].map((name) => `--${name}:inherit`).join(';');

/** Height in pixels that a diagram leaves free under the bar, so that the start of the text about a pick is in view. */
const ROOM_BELOW = 170;

/** Width of the text about a pick beside its diagram, the space between them, and the least height of both, in pixels. */
const TEXT_WIDTH = 370;
const TEXT_GAP = 14;
const LEAST_HEIGHT = 340;

/** The least width in pixels of a comparison that has the text beside it. */
const LEAST_BESIDE = 660;

/**
 * Style of the buttons that pick a part or a step, and of what they light and show. A diagram scrolls in a frame that
 * fits on the screen. The text about a pick is under it and takes only the room that it needs, and the bar above the
 * diagram, which goes from step to step, is all that stays in view.
 */
export const FOCUS_STYLE = `
.viewer:has(.focus){container-type:inline-size}
.focus{display:grid;grid-template-columns:minmax(0,1fr);gap:${TEXT_GAP}px;align-items:start}
.focus .compare-view{max-height:max(240px,calc(100vh - ${BAR_HEIGHT + ROOM_BELOW}px));overflow:auto}
.focus .box[onclick]{cursor:pointer}
.focus .box[onclick]:hover .outline{stroke-width:2.5}
.focus:has(.pick:checked) .drawing :is(.box,.link,.words){${QUIET}}
.focus .drawing :is(.link,.box *,.words *){transition:fill .15s,stroke .15s}
.moves{position:sticky;right:0;display:flex;gap:6px;align-items:center;margin-left:auto;padding-left:8px;background:var(--card)}
.at{min-width:8ch;font-size:13px;font-weight:600;text-align:center;font-variant-numeric:tabular-nums}
.lists{display:grid;gap:12px}
.picks{margin:0;padding:0;border:0;min-width:0}
.picks legend{padding:0 0 4px;font-size:13px;font-weight:600;color:var(--muted)}
.picks>div{display:flex;flex-wrap:wrap;gap:6px}
.picks label,.move{position:relative;padding:3px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--inset);font:600 13px/1.5 system-ui,sans-serif;color:var(--fg);cursor:pointer}
.picks label{max-width:100%;overflow-wrap:anywhere}
.picks label:hover,.move:hover{border-color:var(--accent)}
.picks label:active,.move:active{background:var(--accent-bg)}
.picks label:has(:checked){border-color:var(--accent);background:var(--accent-bg);color:var(--accent)}
.picks label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.about{display:none;gap:8px;align-content:start}
.focus:has(.pick--none:checked) .about--none{display:grid}
.about h3{font-size:15px}
.versions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:8px 18px}
.about h4{margin:0 0 2px;font-size:13px;color:var(--muted)}
@keyframes flow{to{stroke-dashoffset:-24}}
@media (prefers-reduced-motion:no-preference){html,.focus .compare-view{scroll-behavior:smooth}}
@media (max-width:600px){.moves{gap:2px;padding-left:4px}.move .word{display:none}.at{min-width:6ch}.tools:has(.moves):has(.zooms){display:grid;grid-template:${BAR_HEIGHT}px 1fr/auto 1fr;row-gap:0;top:-${BAR_HEIGHT}px;height:${2 * BAR_HEIGHT}px}.tools:has(.moves) .zooms{grid-area:1/1/auto/-1;justify-self:start}}
@media (pointer:coarse){.picks label{display:inline-flex;align-items:center;min-height:${LEAST_TOUCH}px}.move{min-width:${LEAST_TOUCH}px}}
@media print{.focus{grid-template-columns:minmax(0,1fr)!important}.abouts{contain:none!important}.focus .compare-view{max-height:none}.lists,.about--none{display:none!important}.about{display:grid;margin-bottom:12px;break-inside:avoid}.focus:has(.pick:checked) .drawing :is(.box,.link,.words){${LIT.replaceAll('inherit', 'inherit!important')}}}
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
		`${chosen} :is(${[...boxes, ...arrows].join(',')}){${LIT}}`,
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

/** Returns the styles of the bar: which step is picked, and which button leads nowhere from there. */
function placeStyle(view, picks) {
	const steps = picks.flatMap(({ type }, index) => (type === 'step' ? [index] : []));
	const inViewer = (index) => `.viewer:has(#${idOf(view, index)}:checked)`;

	return [
		`.viewer:has([name=${view}]) .at::before{content:"${plural(steps.length, 'step')}"}`,
		...steps.map((index, place) => `${inViewer(index)} .at::before{content:"${place + 1} of ${steps.length}"}`),
		`${inViewer('none')} .move--back,${inViewer(steps.at(-1))} .move--next{color:var(--muted);border-style:dashed}`,
	];
}

/**
 * Returns the styles of the picks of one comparison.
 *
 * @param {string} view Name of the comparison, unique on the page.
 * @param {Pick[]} picks What can be picked.
 * @returns {string} CSS.
 */
export function focusStyle(view, picks) {
	return [
		...placeStyle(view, picks),
		...picks.flatMap((pick, index) => [
			styleOf(view, pick, index),
			...(pick.type === 'step' ? motionOf(view, pick, index) : []),
		]),
	].join('\n');
}

/**
 * Returns the styles that put the text about a pick beside its diagrams, on a page with room for both. The text is then
 * as high as the diagrams, and a longer one scrolls.
 *
 * @param {string} view Name of the comparison.
 * @param {number} diagramWidth The width in pixels that the comparison needs to show both diagrams side by side.
 * @returns {string} CSS.
 */
export function besideStyle(view, diagramWidth) {
	const focus = `.focus:has([name=${view}])`;
	const least = Math.max(LEAST_BESIDE, diagramWidth) + TEXT_GAP + TEXT_WIDTH;

	return `
@container (min-width:${least}px){${focus}{grid-template-columns:minmax(0,1fr) ${TEXT_WIDTH}px;align-items:stretch}${focus} .abouts{min-height:${LEAST_HEIGHT}px;overflow:auto;contain:size}${focus} .lists{grid-column:1/-1}}`;
}

/**
 * Runs in the page when something is picked: shows the place of the pick by scrolling the frame of its diagram alone, and
 * never the page. A comparison that follows this one shows its own pick, which a screen reader does not announce.
 */
function onPick(event) {
	const radio = event.target;

	if (radio.type !== 'radio') {
		return;
	}

	const show = (picked, live) => {
		const focus = picked.closest('.focus');
		const { place } = picked.dataset;
		const text = focus.querySelector('.abouts');

		text.setAttribute('aria-live', live);
		text.scrollTop = 0;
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
 * Renders a button that goes to a pick of another comparison, and opens the sections around that.
 *
 * @param {string} view Name of that comparison.
 * @param {number} index Position of the pick.
 * @param {string} text Text of the button.
 * @returns {string} HTML.
 */
export function renderJump(view, index, text) {
	const handler = `var r=document.getElementById('${idOf(view, index)}'),d=r;while(d=d.parentElement)if(d.tagName==='DETAILS')d.open=true;r.focus({preventScroll:true});${PICK};r.closest('.viewer').scrollIntoView()`;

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

/** Renders a button that goes to the step before or after the current one. Before the first is the whole diagram. */
function moveButton(name, label, by, content) {
	const handler = `var v=this.closest('.viewer'),s=Array.from(v.querySelectorAll('.pick--step')),i=s.findIndex(function(r){return r.checked}),r=s[i+${by}]||${by < 0 ? "v.querySelector('.pick--none')" : 's[s.length-1]'};${PICK}`;

	return `<button type="button" class="move move--${name}" aria-label="${label}" onclick="${escapeHtml(handler)}">${content}</button>`;
}

/**
 * Renders the buttons that go from step to step, with the place of the current one, for the bar above a comparison.
 *
 * @returns {string} HTML.
 */
export function renderMoves() {
	return `<div class="moves" role="group" aria-label="Steps">${moveButton('back', 'Back one step', -1, '‹<span class="word"> Back</span>')}<span class="at"></span>${moveButton('next', 'Next step', 1, '<span class="word">Next </span>›')}</div>`;
}

/** Returns the box of a part, or an arrow of a step, on the side that has it. */
function placeOf({ picked, edges }) {
	const [side, lit] = Object.entries(edges).findLast(([, list]) => list.length > 0) ?? [];

	return picked ? `.n${picked[0]}` : `.shot--${side} .link.e${lit[0].index}`;
}

/** Renders the button of one pick, with its place in the diagram and the pick that follows it. */
function renderPick(view, pick, index) {
	const { type, name, follows } = pick;

	return `<label><input class="sr pick pick--${type}" type="radio" name="${view}" id="${idOf(view, index)}" value="${index}" autocomplete="off" data-place="${placeOf(pick)}"${follows === undefined ? '' : ` data-follows="${follows}"`}>${inlineCode(name)}</label>`;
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
	const list = (name, buttons) => `<fieldset class="picks"><legend>${name}</legend><div>${buttons}</div></fieldset>`;
	const abouts = picks.map(({ html }, index) => `<div class="about about--${index}">${html}</div>`);
	const steps = picks.filter(({ type }) => type === 'step').length;
	const none = `<label><input class="sr pick--none" type="radio" name="${view}" id="${idOf(view, 'none')}" value="none" autocomplete="off" checked>All</label>`;

	return `<div class="focus" data-names="${NAMES_HEIGHT}"${follower ? ` data-follower="${follower}"` : ''} onchange="${escapeHtml(`(${onPick})(event)`)}">${comparison}<div class="abouts" tabindex="0" aria-live="polite" role="group" aria-label="What is picked"><div class="about about--none"><p class="muted">Press Next to follow it in ${plural(steps, 'step')}, or select a part, here or in the diagram, to see more about it.</p>${start}</div>${abouts.join('')}</div><div class="lists">${list('Steps', buttonsOf('step'))}${list('Parts', none + buttonsOf('part'))}</div></div>`;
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
