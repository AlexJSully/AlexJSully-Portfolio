// Shows a small box beside something: the source of a statement, what an artifact is, or the exact value of a mark in a
// chart. It opens at once for a pointer, for the keyboard, and for a tap.
import { LEAST_TOUCH } from '../text/html.mjs';

/**
 * Style of the box and of what opens it. A mark in a chart is small, so the area that answers a pointer is larger than what
 * is drawn.
 */
export const TIP_STYLE = `
#preview{display:none;position:fixed;inset:auto;width:max-content;max-width:min(420px,calc(100vw - 16px));max-height:min(320px,60vh);margin:0;padding:10px 14px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--fg);box-shadow:0 6px 20px rgb(0 0 0/.18);font:13px/1.5 system-ui,sans-serif;text-align:left;overflow:auto}
#preview:popover-open{display:block}
#preview p+p{margin-top:8px}
#preview:has(>.source){width:min(420px,calc(100vw - 16px))}
:where([data-tip]){cursor:default}
@media (pointer:coarse){#preview .link{display:inline-flex;align-items:center;min-height:${LEAST_TOUCH}px}#preview .link::before{top:calc(50% - .5em)}}
@media print{#preview{display:none!important}}
`;

/** The box, which is empty until a reader points at something. */
export const PREVIEW = '<div id="preview" popover="manual" role="group" aria-label="More about this"></div>';

/** Attributes with which something opens the box when the keyboard reaches it. */
export const ON_FOCUS = ` onfocus="document.getElementById('page').onpointerover(event)" onblur="document.getElementById('page').onpointerout(event)"`;

/**
 * Runs in the page when a pointer or the keyboard reaches something that has a box, or when a finger taps it: shows the box
 * beside it. An open box stays open while the pointer is on it.
 */
export function showTip(event) {
	const box = document.getElementById('preview');
	const mark = event.target.closest('[data-source],[data-about],[data-tip]');

	if (!box || (!mark && !box.contains(event.target))) {
		return;
	}

	clearTimeout(box.closing);
	box.closing = null;

	// The keyboard focus that a tap brings has no pointer, and must not hide that it was a tap.
	if (event.pointerType) {
		box.byTouch = event.pointerType === 'touch';
	}

	// A finger that scrolls past a mark touches it as well, so only a tap opens the box.
	if (!mark || (event.pointerType === 'touch' && event.type !== 'click')) {
		return;
	}

	const { source, about, tip } = mark.dataset;
	const page = document.getElementById('page');
	// What is outside an open dialog cannot be reached, so the box moves into the dialog that holds the mark.
	const home = mark.closest('dialog') ?? page;

	if (box.parentNode !== home) {
		home.append(box);
	}

	if (source) {
		box.replaceChildren(document.querySelector(`#source-${source} .source`).cloneNode(true));
	} else if (about) {
		box.replaceChildren(...document.getElementById(about).cloneNode(true).childNodes);
	} else {
		box.textContent = tip;
	}

	if (!box.matches(':popover-open')) {
		box.showPopover();

		// The scroll of the page, a key without a focus and a press beside the page do not pass through it.
		for (const type of ['onscroll', 'onkeydown', 'onpointerdown']) {
			document[type] = page[type];
		}
	}

	const place = mark.getBoundingClientRect();
	const size = box.getBoundingClientRect();
	const below = place.bottom + 8;
	const top = below + size.height > innerHeight - 8 ? place.top - size.height - 8 : below;

	box.style.left = `${Math.max(8, Math.min(place.left - 20, innerWidth - size.width - 8))}px`;
	box.style.top = `${Math.max(8, top)}px`;
	box.mark = mark;
	box.markTop = place.top;
}

/**
 * Runs in the page when it scrolls, or a part of it that calls this: keeps the box beside what it explains, and closes it
 * once that is out of view.
 */
export function followTip() {
	const box = document.getElementById('preview');

	if (!box?.matches(':popover-open')) {
		return;
	}

	const { top, bottom } = box.mark.getBoundingClientRect();
	const part = box.mark.closest('[onscroll]:not(#page)')?.getBoundingClientRect();

	if (bottom < Math.max(0, part?.top ?? 0) || top > Math.min(innerHeight, part?.bottom ?? innerHeight)) {
		box.hidePopover();

		return;
	}

	box.style.top = `${Number.parseFloat(box.style.top) + top - box.markTop}px`;
	box.markTop = top;
}

/** Runs in the page when a pointer or the keyboard leaves something: closes the box a moment later, unless it is in use. */
export function leaveTip(event) {
	const box = document.getElementById('preview');

	if (!box?.matches(':popover-open') || box.closing || event.pointerType === 'touch') {
		return;
	}

	box.closing = setTimeout(() => {
		const reached = document.activeElement;

		box.closing = null;

		if (
			!reached.matches(':focus-visible') ||
			!(box.contains(reached) || reached.dataset.source || reached.dataset.about)
		) {
			box.hidePopover();
		}
	}, 250);
}

/** Runs in the page when a pointer goes down: closes the box when that is somewhere else. */
export function dropTip(event) {
	const box = document.getElementById('preview');

	if (
		box?.matches(':popover-open') &&
		!box.contains(event.target) &&
		!event.target.closest('[data-source],[data-about],[data-tip]')
	) {
		box.hidePopover();
	}
}

/**
 * Runs in the page on a click: a tap on something that has a box shows it, in place of following a link. A click with a
 * mouse on something that only has a box shows it too.
 */
export function tapTip(event) {
	const box = document.getElementById('preview');
	const mark = event.target.closest('[data-source],[data-about],[data-tip]');

	if (!mark || event.defaultPrevented || (mark.dataset.source && !(box.byTouch && event.detail > 0))) {
		return;
	}

	event.preventDefault();
	document
		.getElementById('page')
		.onpointerover({ type: 'click', pointerType: box.byTouch ? 'touch' : 'mouse', target: mark });
}

/** Runs in the page when a key goes down: Escape closes the box, and nothing else. */
export function closeTip(event) {
	const box = document.getElementById('preview');

	if (event.key === 'Escape' && box?.matches(':popover-open')) {
		event.preventDefault();
		box.hidePopover();
	}
}
