// Lets a reader zoom a diagram with buttons, keys, the wheel, or two fingers. Every drawing in one viewer has the same
// zoom, so that both sides of a comparison stay alike.
import { LEAST_TOUCH, handler } from './html.mjs';

/** Style of the buttons, and of the drawings that they zoom, whose `--w` is their own width in pixels. */
export const ZOOM_STYLE = `
.drawing{width:calc(var(--w)*var(--zoom,1)*1px);height:auto;max-width:none}
.zooms{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--line);border-radius:8px;background:var(--inset)}
.zooms button{min-width:30px;padding:4px 8px;border:1px solid transparent;border-radius:6px;background:none;color:var(--fg);font:600 13px/1.5 system-ui,sans-serif;cursor:pointer}
.zooms button:hover{border-color:var(--accent)}
.viewer:has(.drawing) :is(.compare-view,.diagram){touch-action:pan-x pan-y}
@media (pointer:coarse){.zooms{padding:0}.zooms button{min-width:${LEAST_TOUCH}px;min-height:${LEAST_TOUCH}px}}
@media print{.drawing{width:auto;max-width:100%}}
`;

/**
 * Runs in the page: zooms the diagrams of a viewer. What is under the pointer, or in the middle without one, stays where it
 * is.
 */
function zoomDiagram(event) {
	const LEAST = 0.25;
	const MOST = 4;
	const STEP = 1.25;
	const viewer = event.currentTarget;
	const frame = viewer.querySelector('.compare-view,.diagram');
	const { type, target, key } = event;
	const now = Number(viewer.style.getPropertyValue('--zoom') || 1);
	const onButton = target.closest?.('[data-zoom]')?.dataset.zoom;
	const set = (zoom) => viewer.style.setProperty('--zoom', Math.min(MOST, Math.max(LEAST, zoom)).toFixed(3));
	const say = () => {
		const zoom = Number(viewer.style.getPropertyValue('--zoom'));

		viewer.querySelector('[data-zoomed]').textContent = `Zoom ${Math.round(100 * zoom)}%`;
	};
	const reset = () => {
		set(1);
		frame.scrollTo({ left: 0, top: 0, behavior: 'instant' });
		say();
	};
	const fit = () => {
		let low = LEAST;
		let high = 1;

		set(high);

		// How wide a comparison is depends on whether its sides are beside each other, so the page itself is asked.
		for (let round = 0; round < 8 && high - low > 0.01; round += 1) {
			const isTooLarge = frame.scrollWidth > frame.clientWidth + 1 || frame.scrollHeight > frame.clientHeight + 1;

			if (round === 0 && !isTooLarge) {
				break;
			}

			if (isTooLarge) {
				high = Number(viewer.style.getPropertyValue('--zoom'));
			} else {
				low = Number(viewer.style.getPropertyValue('--zoom'));
			}

			set((low + high) / 2);
		}

		if (frame.scrollWidth > frame.clientWidth + 1 || frame.scrollHeight > frame.clientHeight + 1) {
			set(low);
		}

		frame.scrollTo({ left: 0, top: 0, behavior: 'instant' });
		say();
	};
	const zoomTo = (zoom, at) => {
		const view = frame.getBoundingClientRect();
		const x = at?.x ?? view.left + frame.clientWidth / 2;
		const y = at?.y ?? view.top + frame.clientHeight / 2;
		const drawings = [...frame.querySelectorAll('.drawing')];
		const isUnder = (box) => box.left <= x && x <= box.right && box.top <= y && y <= box.bottom;
		const drawing = drawings.findLast((item) => isUnder(item.getBoundingClientRect())) ?? drawings[0];
		const before = drawing.getBoundingClientRect();

		set(zoom);

		const moved = (start, size, place) => {
			const after = drawing.getBoundingClientRect();

			return ((place - before[start]) / before[size]) * after[size] + after[start] - place;
		};

		frame.scrollTo({
			left: frame.scrollLeft + moved('left', 'width', x),
			top: frame.scrollTop + moved('top', 'height', y),
			behavior: 'instant',
		});

		// A frame that grows with its drawing has nothing to scroll, so the page does. A button would leave the pointer.
		if (at) {
			window.scrollBy({ top: moved('top', 'height', y), behavior: 'instant' });
		}

		say();
	};

	if (type === 'wheel') {
		if ((event.ctrlKey || event.metaKey) && frame.contains(target)) {
			const turned = event.deltaY * (event.deltaMode === 1 ? 16 : 1);

			event.preventDefault();
			zoomTo(now * Math.exp(-Math.max(-25, Math.min(25, turned)) / 100), { x: event.clientX, y: event.clientY });
		}
	} else if (type === 'touchstart' || type === 'touchmove') {
		const [one, other] = event.touches;

		if (other && frame.contains(target)) {
			const apart = Math.hypot(one.clientX - other.clientX, one.clientY - other.clientY);

			event.preventDefault();

			if (type === 'touchstart') {
				viewer.pinch = { apart, zoom: now };
			} else if (viewer.pinch) {
				zoomTo((viewer.pinch.zoom * apart) / viewer.pinch.apart, {
					x: (one.clientX + other.clientX) / 2,
					y: (one.clientY + other.clientY) / 2,
				});
			}
		}
	} else if (type === 'keydown') {
		const action = { '-': 1 / STEP, '+': STEP, '=': STEP, 0: 0 }[key];

		if (action !== undefined && !event.ctrlKey && !event.metaKey && !event.altKey) {
			event.preventDefault();

			if (action) {
				zoomTo(now * action);
			} else {
				reset();
			}
		}
	} else if (type === 'dblclick') {
		if (frame.contains(target) && !target.closest('.box,.link,.words,.frame-name,button,input')) {
			reset();
		}
	} else if (onButton === 'fit') {
		fit();
	} else if (onButton === 'reset') {
		reset();
	} else if (onButton) {
		zoomTo(now * (onButton === 'in' ? STEP : 1 / STEP));
	}
}

/**
 * The attributes of a viewer whose diagrams zoom, with a space before them. The code stands in one of them, which the
 * others call.
 */
export const ZOOMABLE = ` ondblclick="${handler(zoomDiagram)}"${['click', 'wheel', 'keydown', 'touchstart', 'touchmove']
	.map((type) => ` on${type}="this.ondblclick(event)"`)
	.join('')}`;

/** Renders one button. */
const button = (action, text, title, keys) =>
	`<button type="button" data-zoom="${action}" aria-label="${title}" title="${title}${keys ? ` (${keys})` : ''}">${text}</button>`;

/** The buttons that zoom, for the bar of a viewer. */
export const ZOOM_BUTTONS = `<div class="zooms" role="group" aria-label="Zoom">${button('out', '−', 'Zoom out', '− key, or Ctrl or ⌘ with the wheel')}${button('in', '+', 'Zoom in', '+ key, or Ctrl or ⌘ with the wheel')}${button('fit', 'Fit', 'Fit all of it')}${button('reset', '100%', 'Back to 100%', '0 key, or double-click beside the boxes')}<span class="sr" role="status" data-zoomed></span></div>`;
