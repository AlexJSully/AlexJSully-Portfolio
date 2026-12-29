// The mouse of a page on a desktop, and the finger on a page that acts as a phone, behind the same three moves.
import { usesTouch } from './browser.mjs';

/** @typedef {{ x: number, y: number }} Point A point of the page's visible part. */

/**
 * What points at a page.
 *
 * @typedef {object} Pointer
 * @property {boolean} isFinger Whether it is a finger, which a page sees only while it touches the screen.
 * @property {(point: Point) => Promise<void>} down Presses at a point.
 * @property {(point: Point) => Promise<void>} move Moves to a point. A finger has to be pressed for it.
 * @property {() => Promise<void>} up Lets go.
 */

/** The connection through which each page gets its touches. */
const connections = new WeakMap();

/** Sends one touch event, as a touch screen does. */
async function touch(page, type, points) {
	if (!connections.has(page)) {
		connections.set(page, page.context().newCDPSession(page));
	}

	const connection = await connections.get(page);

	await connection.send('Input.dispatchTouchEvent', { type, touchPoints: points });
}

/**
 * Returns what points at a page.
 *
 * @param {import('playwright-core').Page} page The page.
 * @returns {Pointer} A finger on a page that acts as a phone, and the mouse on any other.
 */
export function pointerOf(page) {
	if (usesTouch(page)) {
		return {
			isFinger: true,
			down: (point) => touch(page, 'touchStart', [point]),
			move: (point) => touch(page, 'touchMove', [point]),
			up: () => touch(page, 'touchEnd', []),
		};
	}

	return {
		isFinger: false,
		async down({ x, y }) {
			await page.mouse.move(x, y);
			await page.mouse.down();
		},
		move: ({ x, y }) => page.mouse.move(x, y),
		up: () => page.mouse.up(),
	};
}
