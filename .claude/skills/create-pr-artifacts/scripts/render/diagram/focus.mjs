// Lets a reader pick one part or one step of a comparison, which lights it in both diagrams, turns the rest grey, and shows
// what there is to know about it. A comparison can have more than one scene, each with diagrams and steps of its own, of
// which one is shown. One set of radio buttons holds the choice, so that it works from a keyboard.
import { NAMES_HEIGHT, stackStyle } from '../parts/compare.mjs';
import { renderFold } from '../parts/section.mjs';
import { BAR_HEIGHT } from '../parts/viewer.mjs';
import { LEAST_TOUCH, escapeHtml, inlineCode, plural } from '../text/html.mjs';
import { FRAME_MARGIN } from './zoom.mjs';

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

/**
 * One way through a comparison.
 *
 * @typedef {object} Scene
 * @property {Pick[]} picks What can be picked in it. All scenes together number their picks in one row.
 * @property {string} comparison Its two diagrams, as HTML.
 * @property {string} [start] What to show while nothing in it is picked, as HTML.
 * @property {string} [label] Text of the button that shows it, as HTML, where there is more than one.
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

/** Width of the text about a pick beside its diagram, its height above it, and the space between them, in pixels. */
const TEXT_WIDTH = 370;
const TEXT_HEIGHT = 150;
const TEXT_GAP = 14;

/** The least height in pixels of a diagram and the text beside it. */
const LEAST_HEIGHT = 340;

/** Height in pixels of the row above a diagram that explains its colours. */
const LEGEND_HEIGHT = 34;

/** The least height in pixels of the frame of a diagram. */
const LEAST_FRAME = 240;

/**
 * Height in pixels of the window that the frame of a diagram leaves free: with the text above it, and with the text beside
 * it, where the start of the buttons below stays in view.
 */
const ROOM_ABOVE = BAR_HEIGHT + LEGEND_HEIGHT + TEXT_HEIGHT + 3 * TEXT_GAP;
const ROOM_BESIDE = BAR_HEIGHT + LEGEND_HEIGHT + 66;

/**
 * Returns the greatest height of the frame of a diagram, with some room of the window left free, as a property of the
 * comparison. The frame has a container of its own, so a container query about the viewer cannot be about the frame.
 */
const frameHeight = (room) => `--frame:max(${LEAST_FRAME}px,calc(100vh - ${room}px))`;

/** Space above and below a drawing in its frame, with the names of the sides, in pixels. */
const FRAME_SPACE = NAMES_HEIGHT + 24;

/**
 * The sizes, from the largest, at which a comparison opens to fit its frame. A width that needs less than the least puts
 * one side above the other, and a height that needs less than `LEAST_FOR_HEIGHT` scrolls.
 */
const SIZES = [1, 0.95, 0.9, 0.85, 0.8, 0.75];
const LEAST_FOR_HEIGHT = 0.8;

/** Width in pixels up to which a window is that of a phone, whose bar has two rows. */
const PHONE = 600;

/** The least width in pixels of a comparison that has the text beside it. */
const LEAST_BESIDE = 660;

/**
 * Style of the buttons that pick a part or a step, and of what they light and show. A diagram scrolls in a frame that
 * fits on the screen under the text about a pick, whose height is fixed, so that the diagram stays where it is.
 */
export const FOCUS_STYLE = `
.viewer:has(.focus){container-type:inline-size}
.focus{${frameHeight(ROOM_ABOVE)};display:grid;grid-template-columns:minmax(0,1fr);gap:${TEXT_GAP}px;align-items:start}
.focus .compare-view{max-height:var(--frame);overflow:auto}
.focus .box[onclick]{cursor:pointer}
.focus .box[onclick]:hover .outline{stroke-width:2.5}
.focus:has(.pick:checked) .drawing :is(.box,.link,.words){${QUIET}}
.focus .drawing :is(.link,.box *,.words *){transition:fill .15s,stroke .15s}
.moves{position:sticky;right:0;display:flex;gap:6px;align-items:center;margin-left:auto;padding-left:8px;background:var(--card)}
.move[aria-disabled=true]{border-color:var(--edge);background:none;color:var(--muted);cursor:default}
.at{min-width:8ch;font-size:13px;font-weight:600;text-align:center;font-variant-numeric:tabular-nums}
.scene{display:grid;grid-template-columns:minmax(0,1fr);min-width:0}
.lists{gap:12px}
.picks{margin:0;padding:0;border:0;min-width:0}
.picks legend{padding:0 0 4px;font-size:13px;font-weight:600;color:var(--muted)}
.picks>div{display:flex;flex-wrap:wrap;gap:6px}
.picks label,.move{position:relative;padding:3px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--inset);font:600 13px/1.5 system-ui,sans-serif;color:var(--fg);cursor:pointer}
.picks label{max-width:100%;overflow-wrap:anywhere}
.picks label:hover,.move:hover{border-color:var(--accent)}
.picks label:active,.move:active{background:var(--accent-bg)}
.picks label:has(:checked){border-color:var(--accent);background:var(--accent-bg);color:var(--accent)}
.scenes{grid-column:1/-1}
.scenes>div{flex-direction:column}
.scenes label{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;padding:6px 10px;font-weight:400}
.scenes code{font-weight:600}
.scenes .chip{margin-left:auto}
.picks label:has(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}
.abouts{box-sizing:border-box;height:${TEXT_HEIGHT}px;padding:10px 14px;overflow:auto;border:1px solid var(--line);border-radius:10px}
.about{display:none;gap:8px;align-content:start}
.about h3{font-size:15px}
.versions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:8px 18px}
.about h4{margin:0 0 2px;font-size:13px;color:var(--muted)}
@keyframes flow{from{stroke-dasharray:7 5;stroke-dashoffset:0}to{stroke-dasharray:7 5;stroke-dashoffset:-24}}
@media (prefers-reduced-motion:no-preference){html,.focus .compare-view{scroll-behavior:smooth}}
@media (max-width:${PHONE}px){.focus{--frame:max(${LEAST_FRAME}px,50vh)}.moves{gap:2px;padding-left:4px}.move--back .word{display:none}.at{min-width:6ch}.tools:has(.moves):has(.zooms){display:grid;grid-template:${BAR_HEIGHT}px 1fr/auto 1fr;row-gap:0;top:-${BAR_HEIGHT}px;height:${2 * BAR_HEIGHT}px}.tools:has(.moves) .zooms{grid-area:1/1/auto/-1;justify-self:start}}
@media (pointer:coarse){.picks label{display:inline-flex;align-items:center;min-height:${LEAST_TOUCH}px}.move{min-width:${LEAST_TOUCH}px}}
@media print{.focus{grid-template-columns:minmax(0,1fr)!important}.abouts{contain:none!important;height:auto!important;border:0}.focus .compare-view{max-height:none}.focus :is(.lists,.scenes,.about--start){display:none}.about{display:grid;margin-bottom:12px;break-inside:avoid}.focus:has(.pick:checked) .drawing :is(.box,.link,.words){${LIT.replaceAll('inherit', 'inherit!important')}}}
`;

/** Returns the `id` of the button of a pick. */
const idOf = (view, index) => `${view}-${index}`;

/** Returns what names, in place of a position, that nothing is picked in a scene. */
const noneOf = (scene) => (scene === 0 ? 'none' : `none-${scene}`);

/** Returns the position of the first pick of a scene among the picks of all. */
const firstOf = (scenes, scene) => scenes.slice(0, scene).reduce((count, picks) => count + picks.length, 0);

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

/** Returns the styles that make a step's arrows wide, and move a few times the way the step goes, with what goes along them. */
function motionOf(view, { edges }, index) {
	return Object.entries(edges).flatMap(([side, list]) =>
		list.map(({ index: edge, reversed }) => {
			const shot = `.focus:has(#${idOf(view, index)}:checked) .shot--${side}`;
			const arrow = `${shot} .link.e${edge}`;
			const token = reversed
				? ''
				: `${shot} .token.e${edge}{visibility:visible;--travel:travel;--arrive:arrive}\n`;

			return `${token}${arrow}{stroke-width:4}\n@media (prefers-reduced-motion:no-preference){${arrow}{animation:flow .9s linear 3${reversed ? ' reverse' : ''}}}`;
		}),
	);
}

/** Returns the styles of the bar that say which step of which scene is picked. */
function placeStyle(view, scenes) {
	const isOne = scenes.length === 1;
	const shows = (selector, text) => `.viewer:has(${selector}) .at::before{content:"${text}"}`;
	return scenes.flatMap((picks, scene) => {
		const steps = picks.flatMap(({ type }, index) => (type === 'step' ? [firstOf(scenes, scene) + index] : []));
		const place = isOne ? '' : `Record ${scene + 1} of ${scenes.length}`;

		return [
			isOne
				? shows(`[name=${view}]`, plural(steps.length, 'step'))
				: shows(`.of--${view}-${scene}:checked`, place),
			...steps.flatMap((index, step) => {
				const at = `#${idOf(view, index)}:checked`;
				const count = `${step + 1} of ${steps.length}`;

				return isOne
					? [shows(at, count)]
					: [shows(at, `${place}, step ${count}`), `@media (max-width:600px){${shows(at, `Step ${count}`)}}`];
			}),
		];
	});
}

/** Returns the styles that show one scene, with what there is to say about it before anything in it is picked. */
function sceneStyle(view, scenes) {
	return scenes.flatMap((_, scene) => {
		const isShown = `.focus:has(.of--${view}-${scene}:checked)`;

		return [
			`@media not print{.focus:has(#${idOf(view, noneOf(scene))}:checked) .about--${noneOf(scene)}{display:grid}}`,
			...(scenes.length === 1
				? []
				: [
						`@media not print{${isShown} .scene:not(.scene--${scene}){display:none}}`,
						`${isShown} .scenes label:has(#${idOf(view, noneOf(scene))}){border-color:var(--accent);background:var(--accent-bg)}`,
					]),
		];
	});
}

/**
 * Returns the styles of the picks of one comparison.
 *
 * @param {string} view Name of the comparison, unique on the page.
 * @param {Pick[][]} scenes What can be picked in each scene.
 * @returns {string} CSS.
 */
export function focusStyle(view, scenes) {
	return [
		...placeStyle(view, scenes),
		...sceneStyle(view, scenes),
		...scenes
			.flat()
			.flatMap((pick, index) => [
				styleOf(view, pick, index),
				...(pick.type === 'step' ? motionOf(view, pick, index) : []),
			]),
	].join('\n');
}

/** Returns the styles that open drawings of a height at the largest size that fits a frame, or say that there is more. */
function heightStyle(focus, height, room) {
	const needs = (size) => Math.ceil(height * size) + FRAME_SPACE;
	const tooLarge = SIZES.filter((size) => size >= LEAST_FOR_HEIGHT && needs(size) > LEAST_FRAME);
	const steps = tooLarge.map((size) => {
		const next = SIZES[SIZES.indexOf(size) + 1];
		const isLast = size === LEAST_FOR_HEIGHT;

		return `@media (max-height:${needs(size) + room - 1}px){${focus}{--fit-h:${isLast ? 1 : next};--more:${isLast ? 'block' : 'none'}}}`;
	});

	return `${focus}{--fit-h:1;--more:none}${steps.join('')}`;
}

/**
 * Returns the styles that fit a comparison into the page. Both diagrams stand beside each other, made smaller where that is
 * enough, and otherwise above each other. The text about a pick stands beside them on a page with room for all at their own
 * size, or for one where they are above each other. It is then as high as the diagrams, and a longer one scrolls.
 *
 * @param {string} view Name of the comparison.
 * @param {{ width: number, height: number }} drawing The size of the largest of its drawings in pixels.
 * @param {number} space The space around and between two drawings beside each other in pixels.
 * @returns {string} CSS.
 */
export function fitStyle(view, { width, height }, space) {
	const viewer = `:has([name=${view}])`;
	const focus = `.focus${viewer}`;
	const forBoth = (size) => Math.ceil(2 * width * size) + space;
	const leastFor = (needed) => Math.max(LEAST_BESIDE, needed) + TEXT_GAP + TEXT_WIDTH;
	const stackBelow = forBoth(SIZES.at(-1)) - 1;
	const stacked = leastFor(width + space);
	// With the space around the frame of the diagrams and its border, this is where they no longer fit side by side.
	const last = stackBelow + 2 * FRAME_MARGIN + 2;
	const isStacked = stacked < last ? `(min-width:${stacked}px) and (max-width:${last}px),` : '';
	const narrower = SIZES.slice(1).map(
		(size, index) => `@container (max-width:${forBoth(SIZES[index]) - 1}px){${focus} .drawing{--fit-w:${size}}}`,
	);

	return `
${heightStyle(focus, height, ROOM_ABOVE)}
@container ${isStacked}(min-width:${leastFor(forBoth(1))}px){${focus}{${frameHeight(ROOM_BESIDE)};grid-template:auto auto/minmax(0,1fr) ${TEXT_WIDTH}px;align-items:stretch}${focus} .abouts{order:1;height:auto;min-height:${LEAST_HEIGHT}px;contain:size}${focus} :is(.lists,.scenes){grid-column:1/-1}${focus} .lists{order:2}${focus} .scenes{order:-1}${heightStyle(focus, height, ROOM_BESIDE)}}
@media (max-width:${PHONE}px){${focus}{--fit-h:1;--more:none}}
@media (max-width:${PHONE}px) and (max-height:${2 * (height + FRAME_SPACE)}px){${focus}{--more:block}}
${narrower.join('\n')}
${stackStyle(stackBelow, `${viewer}:not(.abreast)`)}@container (max-width:${stackBelow}px){.viewer:not(.abreast) ${focus} .drawing{--fit-w:1;--fit-h:1}.viewer:not(.abreast) ${focus} .more{display:none}}`;
}

/**
 * Runs in the page when something is picked: shows the place of the pick by scrolling the frame of its diagram alone, and
 * never the page, and says which button of the bar leads nowhere from there. A comparison that follows this one shows its own pick, which a screen reader does not announce.
 */
function onPick(event) {
	const radio = event.target;

	if (radio.type !== 'radio') {
		return;
	}

	const show = (picked, live) => {
		const focus = picked.closest('.focus');
		const stop = Number(picked.dataset.stop);
		const hasStop = (wanted) => focus.querySelector(`[data-stop="${wanted}"]:not(.pick--part)`) !== null;
		const mark = (name, isUseful) =>
			focus.closest('.viewer').querySelector(`.move--${name}`)?.setAttribute('aria-disabled', !isUseful);
		const { place, to } = picked.dataset;
		const text = focus.querySelector('.abouts');

		text.setAttribute('aria-live', live);
		text.scrollTop = 0;
		picked.checked = true;
		mark('back', picked.matches('.pick--part') || hasStop(stop - 1));
		mark('next', hasStop(stop + 1));

		if (!place) {
			return;
		}

		// Of a part that is on both sides, the one after the change is the last.
		const [target, end] = [place, to ?? place].map((selector) => [...focus.querySelectorAll(selector)].at(-1));
		const [near, far] = [target, end].map((element) => element.getBoundingClientRect());
		const view = target.closest('.compare-view');
		const frame = view.getBoundingClientRect();
		const names = Number(focus.dataset.names);
		const top = frame.top + names;
		const reach = (start, stop, room) => {
			const both = [Math.min(near[start], far[start]), Math.max(near[stop], far[stop])];

			return both[1] - both[0] <= room ? both : [near[start], near[stop]];
		};
		const down = reach('top', 'bottom', frame.bottom - top);
		const across = reach('left', 'right', frame.width);
		const box = { top: down[0], bottom: down[1], left: across[0], right: across[1] };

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
 * Returns the attribute that makes a control outside of a comparison go to a pick of it, open the sections around that, and
 * show its diagram. The button of the pick gets the focus.
 *
 * @param {string} view Name of the comparison.
 * @param {number} index Position of the pick.
 * @returns {string} The attribute, with a space before it.
 */
export function jumpTo(view, index) {
	const handler = `var r=document.getElementById('${idOf(view, index)}'),d=r;while(d=d.parentElement)if(d.tagName==='DETAILS')d.open=true;var w=r.closest('.viewer').querySelector('[name^=show-]');if(w)w.checked=true;r.focus({preventScroll:true});${PICK};r.closest('.viewer').scrollIntoView()`;

	return ` onclick="${escapeHtml(handler)}"`;
}

/**
 * Renders a button that goes to a pick of another comparison.
 *
 * @param {string} view Name of that comparison.
 * @param {number} index Position of the pick.
 * @param {string} text Text of the button.
 * @returns {string} HTML.
 */
export const renderJump = (view, index, text) =>
	`<button type="button" class="move"${jumpTo(view, index)}>${escapeHtml(text)}</button>`;

/**
 * Returns the attributes that make a box of the diagram pick its part, or let go of it when it is already picked.
 *
 * @param {string} view Name of the comparison.
 * @param {number} index Position of the part among the picks.
 * @param {number} [scene] Position of its scene.
 * @returns {string} Attributes, with a space before them.
 */
export function pickOnClick(view, index, scene = 0) {
	const handler = `var r=document.getElementById('${idOf(view, index)}');if(r.checked)r=document.getElementById('${idOf(view, noneOf(scene))}');${PICK}`;

	return ` onclick="${escapeHtml(handler)}"`;
}

/**
 * Renders a button that goes to the stop before or after the current one. A part has the stop of its scene, to which Back
 * returns.
 */
function moveButton(name, label, by, content) {
	const from = by < 0 ? `(c.matches('.pick--part')?0:${by})` : by;
	const handler = `var f=this.closest('.viewer').querySelector('.focus'),c=f.querySelector('[data-stop]:checked'),r=f.querySelector('[data-stop="'+(+c.dataset.stop+${from})+'"]:not(.pick--part)')||c;${PICK}`;

	return `<button type="button" class="move move--${name}" aria-label="${label}"${by < 0 ? ' aria-disabled="true"' : ''} onclick="${escapeHtml(handler)}">${content}</button>`;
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

/** Returns the box that a step leads to, on the side that its arrow is picked on. */
function endOf({ picked, nodes, edges }) {
	const [side] = Object.entries(edges).findLast(([, list]) => list.length > 0) ?? [];

	return picked ? null : `.shot--${side} .n${nodes.at(-1)}`;
}

/** Renders the button of one pick, with its place in the diagram, its stop, and the pick that follows it. */
function renderPick(view, pick, { index, scene, stop, isOne }) {
	const { type, name, follows } = pick;
	const inScene = isOne ? '' : `.scene--${scene} `;
	const end = endOf(pick);

	return `<label><input class="sr pick pick--${type} of--${view}-${scene}" type="radio" name="${view}" id="${idOf(view, index)}" value="${index}" autocomplete="off" data-stop="${stop}" data-place="${inScene}${placeOf(pick)}"${end ? ` data-to="${inScene}${end}"` : ''}${follows === undefined ? '' : ` data-follows="${follows}"`}>${inlineCode(name)}</label>`;
}

/** Renders the button that shows a scene as a whole. The first one is chosen at first. */
const renderNone = (view, scene, stop, label) =>
	`<label><input class="sr pick--none of--${view}-${scene}" type="radio" name="${view}" id="${idOf(view, noneOf(scene))}" value="${noneOf(scene)}" autocomplete="off" data-stop="${stop}"${scene === 0 ? ' checked' : ''}>${label}</label>`;

/** Renders a set of buttons under its name, which only a screen reader gets where it is already above them. */
const renderPicks = (name, buttons, { className = '', isNamed = true } = {}) =>
	`<fieldset class="picks${className}"><legend${isNamed ? '' : ' class="sr"'}>${name}</legend><div>${buttons}</div></fieldset>`;

/**
 * Renders a comparison with what can be picked in it.
 *
 * @param {string} view Name of the comparison.
 * @param {Scene[]} scenes Each way through it, of which the first is shown at first.
 * @param {{ follower?: string }} [options] Name of a comparison that moves along with this one.
 * @returns {string} HTML.
 */
export function renderFocus(view, scenes, { follower } = {}) {
	const isOne = scenes.length === 1;
	const all = scenes.map(({ picks }) => picks);
	const stepsOf = (picks) => picks.filter(({ type }) => type === 'step').length;
	// The scenes before one take a stop for each of their steps, and one for the whole of each.
	const stopOf = (scene) => all.slice(0, scene).reduce((count, picks) => count + stepsOf(picks) + 1, 0);
	const drawn = scenes.map(({ comparison }, scene) => `<div class="scene scene--${scene}">${comparison}</div>`);
	const abouts = scenes.map(({ picks, start = '' }, scene) => {
		const told = picks.map(
			({ html }, index) => `<div class="about about--${firstOf(all, scene) + index}">${html}</div>`,
		);
		const count = stepsOf(picks);
		const steps = `Press Next to follow ${isOne ? 'it' : 'this record'} in ${plural(count, 'step')}, or select`;
		const hint = `${count > 0 ? steps : 'Select'} a part, here or in the diagram, to see more about it.`;

		return `<div class="about about--start about--${noneOf(scene)}"><p class="muted">${hint}</p>${start}</div>${told.join('')}`;
	});
	const lists = scenes.map(({ picks }, scene) => {
		const buttonsOf = (type) =>
			picks
				.map((pick, index) =>
					pick.type === type
						? renderPick(view, pick, {
								index: firstOf(all, scene) + index,
								scene,
								// Steps come before parts.
								stop: stopOf(scene) + (type === 'step' ? index + 1 : 0),
								isOne,
							})
						: '',
				)
				.join('');
		const of = isOne ? '' : ` of record ${scene + 1}`;
		const whole = isOne ? renderNone(view, scene, stopOf(scene), 'All') : '';

		return `<div class="lists scene scene--${scene}">${renderPicks(`Steps${of}`, whole + buttonsOf('step'))}${renderFold(`Parts (${picks.length - stepsOf(picks)})`, renderPicks('Parts', buttonsOf('part'), { isNamed: false }))}</div>`;
	});
	const picker = isOne
		? ''
		: renderPicks(
				'Records',
				scenes.map(({ label }, scene) => renderNone(view, scene, stopOf(scene), label)).join(''),
				{ className: ' scenes' },
			);

	return `<div class="focus" data-names="${NAMES_HEIGHT}"${follower ? ` data-follower="${follower}"` : ''} onchange="${escapeHtml(`(${onPick})(event)`)}">${picker}<div class="abouts" tabindex="0" aria-live="polite" role="group" aria-label="Details">${abouts.join('')}</div>${drawn.join('')}${lists.join('')}</div>`;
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
