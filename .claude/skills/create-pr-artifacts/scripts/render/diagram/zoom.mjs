// Lets a reader zoom a diagram with buttons, keys, the wheel, or two fingers, and move it by dragging. Every drawing in one
// viewer has the same zoom, so that both sides of a comparison stay alike.
import { LEAST_TOUCH, handler } from '../text/html.mjs';

/** Room in pixels on each side of a frame, where the wheel scrolls the page. A phone has none. */
export const FRAME_MARGIN = 16;

/**
 * Style of the buttons, and of the drawings that they zoom, whose `--w` is their own width in pixels. Until a reader zooms,
 * a drawing has the size that `--fit-w` and `--fit-h` say fits.
 */
export const ZOOM_STYLE = `
.drawing{width:calc(var(--w)*var(--zoom,min(var(--fit-w,1),var(--fit-h,1)))*1px);height:auto;max-width:none}
.zooms{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--edge);border-radius:8px;background:var(--inset)}
.zooms button{min-width:30px;padding:4px 8px;border:1px solid transparent;border-radius:6px;background:none;color:var(--fg);font:600 13px/1.5 system-ui,sans-serif;cursor:pointer}
.zooms button:hover{border-color:var(--accent)}
.zooms button:active{background:var(--accent-bg)}
.viewer:has(.drawing) :is(.compare-view,.diagram){touch-action:pan-x pan-y;overscroll-behavior-x:contain}
.movable{cursor:grab;user-select:none}
.dragging,.dragging *{cursor:grabbing!important;scroll-behavior:auto!important}
.dragging .drawing{pointer-events:none}
@media (min-width:701px){.viewer:has(.drawing) :is(.compare,.diagram){margin-inline:${FRAME_MARGIN}px}}
@media (pointer:coarse){.zooms{padding:0}.zooms button{min-width:${LEAST_TOUCH}px;min-height:${LEAST_TOUCH}px}}
@media print{.drawing{width:auto;max-width:100%}.viewer:has(.drawing) :is(.compare-view,.diagram){height:auto!important;max-height:none!important;overflow:visible!important}}
`;

/**
 * Runs in the page: zooms and moves the diagrams of a viewer. A zoom glides to its size, a little in each frame, and what
 * is under the pointer, or in the middle without one, stays where it is. The wheel zooms once the pointer has moved inside
 * a diagram or has rested there, so that a page that scrolls past goes on scrolling.
 */
function zoomDiagram(event) {
	const LEAST = 0.25;
	const MOST = 4;
	const STEP = 1.25;
	// The least zoom at which the text of a drawing can still be read, below which Fit does not go.
	const LEAST_READABLE = 0.6;
	const REST_MS = 300;
	const LEAST_DRAG = 4;
	// How long a glide takes to get about two thirds of the way, and how little of it is left when it ends.
	const GLIDE_MS = 70;
	const LEAST_LEFT = 0.002;
	const FRAME_MS = 16;
	// How far the wheel turns to zoom by about 2.7 times, alone and with Ctrl or ⌘, which a pinch on a trackpad sends.
	const TURN = 600;
	const PINCH_TURN = 100;
	// The most that one event of the wheel zooms, as a logarithm.
	const MOST_TURN = 0.18;
	const viewer = event.currentTarget;
	// Of more than one diagram, a reader has chosen one, and of a text none is shown.
	const frames = [...viewer.querySelectorAll('.compare-view,.diagram')];
	const frame = frames.find((item) => item.getClientRects().length > 0);

	if (!frame) {
		return;
	}

	const { type, target, key } = event;
	const onButton = target.closest?.('[data-zoom]')?.dataset.zoom;
	const shown = () => {
		const drawing = frame.querySelector('.drawing');
		const own = Number(getComputedStyle(drawing).getPropertyValue('--w'));

		return Number(viewer.style.getPropertyValue('--zoom')) || drawing.getBoundingClientRect().width / own;
	};
	const limit = (zoom) => Math.min(MOST, Math.max(LEAST, zoom));
	const set = (zoom) => viewer.style.setProperty('--zoom', limit(zoom).toFixed(4));
	const wanted = viewer.glide?.zoom ?? shown();
	const isTooWide = () => frame.scrollWidth > frame.clientWidth + 1;
	const isTooLarge = () => isTooWide() || frame.scrollHeight > frame.clientHeight + 1;
	const mark = () => frame.classList.toggle('movable', isTooLarge());
	const say = () => {
		viewer.querySelector('[data-zoomed]').textContent = `Zoom ${Math.round(100 * shown())}%`;
		mark();
	};
	const halt = () => {
		if (viewer.glide) {
			cancelAnimationFrame(viewer.glide.next);
			viewer.glide = null;
			say();
		}
	};
	const placeOf = (at) => {
		const view = frame.getBoundingClientRect();

		return at ?? { x: view.left + frame.clientWidth / 2, y: view.top + frame.clientHeight / 2 };
	};
	// The point of a drawing that stays where it is, as a part of its width and height.
	const pointAt = (at) => {
		const { x, y } = placeOf(at);
		const drawings = [...frame.querySelectorAll('.drawing')];
		const isUnder = (box) => box.left <= x && x <= box.right && box.top <= y && y <= box.bottom;
		const drawing = drawings.findLast((item) => isUnder(item.getBoundingClientRect())) ?? drawings[0];
		const box = drawing.getBoundingClientRect();

		return { drawing, across: (x - box.left) / box.width, down: (y - box.top) / box.height };
	};
	const putBack = ({ drawing, across, down }, at) => {
		const { x, y } = placeOf(at);
		const box = drawing.getBoundingClientRect();

		frame.scrollTo({
			left: frame.scrollLeft + box.left + across * box.width - x,
			top: frame.scrollTop + box.top + down * box.height - y,
			behavior: 'instant',
		});
	};
	// Goes on from where another glide is, and `draw` places the drawing with what is left of the way.
	const glideTo = (zoom, draw, about = {}) => {
		const from = shown();
		const glide = { ...about, zoom: limit(zoom), last: viewer.glide?.last };
		let left = 1;
		let gone = 0;
		const step = (time) => {
			// After a frame that took long, it goes on from where it was and does not jump ahead.
			gone += Math.min(2 * FRAME_MS, glide.last ? time - glide.last : FRAME_MS) / GLIDE_MS;
			// The wheel is already turning, so only a button or a key starts slowly.
			left = Math.exp(-gone) * (glide.at ? 1 : 1 + gone);
			glide.last = time;

			if (left < LEAST_LEFT || matchMedia('(prefers-reduced-motion:reduce)').matches) {
				left = 0;
			}

			set(glide.zoom * (from / glide.zoom) ** left);
			draw(left);

			if (left) {
				glide.next = requestAnimationFrame(step);
			} else {
				viewer.glide = null;
				say();
			}
		};

		cancelAnimationFrame(viewer.glide?.next);
		viewer.glide = glide;
		glide.next = requestAnimationFrame(step);
	};
	const zoomTo = (zoom, at) => {
		const { glide } = viewer;
		const isSame = glide?.point && glide.at?.x === at?.x && glide.at?.y === at?.y;
		const point = isSame ? glide.point : pointAt(at);

		// The frame keeps its height under a pointer, which would otherwise be outside of it when the drawing shrinks.
		if (at) {
			frame.style.height ||= `${frame.offsetHeight}px`;
		}

		glideTo(zoom, () => putBack(point, at), { point, at });
	};
	// Goes to a zoom at the top left corner, in a frame that is as tall as the drawing then needs.
	const goHome = (zoom) => {
		const from = { zoom: shown(), left: frame.scrollLeft, top: frame.scrollTop, height: frame.offsetHeight };

		frames.forEach((item) => {
			item.style.height = '';
		});
		set(zoom);

		const height = frame.offsetHeight;

		set(from.zoom);
		frame.style.height = `${from.height}px`;
		frame.scrollTo({ left: from.left, top: from.top, behavior: 'instant' });
		glideTo(zoom, (left) => {
			frame.style.height = left ? `${height + (from.height - height) * left}px` : '';
			frame.scrollTo({ left: from.left * left, top: from.top * left, behavior: 'instant' });
		});
	};
	// How wide a comparison is depends on whether its sides are beside each other, so the page itself is asked.
	const largestThat = (isTooMuch) => {
		const before = { zoom: shown(), left: frame.scrollLeft, top: frame.scrollTop, height: frame.style.height };
		let low = LEAST;
		let high = 1;

		frame.style.height = '';
		set(high);

		if (isTooMuch()) {
			while (high - low > 0.005) {
				const middle = (low + high) / 2;

				set(middle);

				if (isTooMuch()) {
					high = middle;
				} else {
					low = middle;
				}
			}
		} else {
			low = high;
		}

		set(before.zoom);
		frame.style.height = before.height;
		frame.scrollTo({ left: before.left, top: before.top, behavior: 'instant' });

		return low;
	};
	const putAbreast = (isAbreast) => viewer.classList.toggle('abreast', isAbreast);
	// The sides go where all of them fits the largest. Where no text could be read then, only the width has to fit.
	const sizeThatFits = () => {
		const [own, abreast] = [false, true].map((isAbreast) => {
			putAbreast(isAbreast);

			return largestThat(isTooLarge);
		});
		const largest = Math.max(own, abreast);

		putAbreast(largest >= LEAST_READABLE && abreast > own);

		return largest >= LEAST_READABLE ? largest : Math.max(LEAST_READABLE, largestThat(isTooWide));
	};

	if (type === 'wheel') {
		const isAsked = event.ctrlKey || event.metaKey;
		const isSideways = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);

		if (!frame.contains(target) || (isSideways && !isAsked)) {
			return;
		}

		const rested = event.timeStamp - (viewer.wheeledAt ?? event.timeStamp) > REST_MS;
		const isAtLimit = event.deltaY > 0 ? wanted <= LEAST : wanted >= MOST;

		viewer.wheeledAt = event.timeStamp;
		viewer.isReady ||= rested;

		// A new turn of the wheel that has nothing left to zoom scrolls the page.
		if (rested || !isAtLimit) {
			viewer.isSpent = isAtLimit;
		}

		if (isAsked || (viewer.isReady && !viewer.isSpent)) {
			const turned = (event.deltaY * (event.deltaMode === 1 ? 16 : 1)) / (isAsked ? PINCH_TURN : TURN);
			const by = Math.exp(-Math.max(-MOST_TURN, Math.min(MOST_TURN, turned)));

			event.preventDefault();
			zoomTo(wanted * by, { x: event.clientX, y: event.clientY });
		}
	} else if (type === 'pointerover') {
		viewer.lastAt ??= `${event.screenX} ${event.screenY}`;
		mark();
	} else if (type === 'pointerleave') {
		viewer.isReady = false;
		viewer.lastAt = null;
	} else if (type === 'pointerdown') {
		// A finger moves a diagram by scrolling it.
		if (
			event.button === 0 &&
			event.pointerType !== 'touch' &&
			frame.contains(target) &&
			!target.closest('input,button,label')
		) {
			viewer.drag = { x: event.clientX, y: event.clientY, left: frame.scrollLeft, top: frame.scrollTop };
		}
	} else if (type === 'pointermove') {
		const at = `${event.screenX} ${event.screenY}`;

		// A button that is let go outside of the viewer is not reported here.
		if (!(event.buttons & 1)) {
			viewer.drag = null;
		}

		const { drag } = viewer;

		// A page that scrolls under a pointer reports a move as well, at the same place on the screen.
		if (viewer.lastAt && viewer.lastAt !== at) {
			viewer.isReady = frame.contains(target);
		}

		viewer.lastAt = at;

		if (!drag) {
			return;
		}

		const [x, y] = [event.clientX - drag.x, event.clientY - drag.y];

		if (!drag.isMoving && Math.hypot(x, y) > LEAST_DRAG && frame.classList.contains('movable')) {
			drag.isMoving = true;

			if (viewer.glide) {
				halt();
				Object.assign(drag, { left: frame.scrollLeft + x, top: frame.scrollTop + y });
			}

			frame.setPointerCapture(event.pointerId);
			frame.classList.add('dragging');
		}

		if (drag.isMoving) {
			frame.scrollTo({ left: drag.left - x, top: drag.top - y, behavior: 'instant' });
		}
	} else if (type === 'pointerup' || type === 'pointercancel') {
		viewer.drag = null;
		// The click that ends a drag comes after this, and must not select what is under the pointer.
		setTimeout(() => frame.classList.remove('dragging'));
	} else if (type === 'dragstart') {
		if (frame.contains(target)) {
			event.preventDefault();
		}
	} else if (type === 'touchstart' || type === 'touchmove') {
		const [one, other] = event.touches;

		if (!frame.contains(target)) {
			return;
		}

		if (type === 'touchstart') {
			halt();
		}

		if (other) {
			const apart = Math.hypot(one.clientX - other.clientX, one.clientY - other.clientY);
			const at = { x: (one.clientX + other.clientX) / 2, y: (one.clientY + other.clientY) / 2 };

			event.preventDefault();

			// Two fingers hold the drawing: it follows them at once, and does not glide.
			if (type === 'touchstart') {
				frame.style.height ||= `${frame.offsetHeight}px`;
				viewer.pinch = { apart, zoom: shown(), point: pointAt(at) };
			} else if (viewer.pinch) {
				set((viewer.pinch.zoom * apart) / viewer.pinch.apart);
				putBack(viewer.pinch.point, at);
				say();
			}
		}
	} else if (type === 'keydown') {
		const action = { '-': 1 / STEP, '+': STEP, '=': STEP, 0: 0 }[key];

		if (action !== undefined && !event.ctrlKey && !event.metaKey && !event.altKey) {
			event.preventDefault();

			if (action) {
				zoomTo(wanted * action);
			} else {
				putAbreast(false);
				goHome(1);
			}
		}
	} else if (type === 'dblclick') {
		if (frame.contains(target) && !target.closest('.box,.link,.words,.frame-name,button,input')) {
			putAbreast(false);
			goHome(1);
		}
	} else if (onButton === 'fit') {
		goHome(sizeThatFits());
	} else if (onButton === 'reset') {
		putAbreast(false);
		goHome(1);
	} else if (onButton) {
		zoomTo(wanted * (onButton === 'in' ? STEP : 1 / STEP));
	}
}

/**
 * The attributes of a viewer whose diagrams zoom, with a space before them. The code stands in one of them, which the
 * others call.
 */
export const ZOOMABLE = ` ondblclick="${handler(zoomDiagram)}"${[
	'click',
	'wheel',
	'keydown',
	'touchstart',
	'touchmove',
	'pointerover',
	'pointerleave',
	'pointerdown',
	'pointermove',
	'pointerup',
	'pointercancel',
	'dragstart',
]
	.map((type) => ` on${type}="this.ondblclick(event)"`)
	.join('')}`;

/** Renders one button. */
const button = (action, text, title, keys) =>
	`<button type="button" data-zoom="${action}" aria-label="${title}" title="${title}${keys ? ` (${keys})` : ''}">${text}</button>`;

/** The buttons that zoom, for the bar of a viewer. */
export const ZOOM_BUTTONS = `<div class="zooms" role="group" aria-label="Zoom">${button('out', '−', 'Zoom out', '− key, or the wheel over the diagram')}${button('in', '+', 'Zoom in', '+ key, or the wheel over the diagram')}${button('fit', 'Fit', 'Fit all of it, or its width')}${button('reset', '100%', 'Back to 100%', '0 key, or double-click beside the boxes')}<span class="sr" role="status" data-zoomed></span></div>`;
