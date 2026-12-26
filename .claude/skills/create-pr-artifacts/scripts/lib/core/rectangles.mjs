// Works with rectangles, each of which has a position, a width and a height.

/** @typedef {{ x: number, y: number, width: number, height: number }} Rectangle */

/**
 * Returns the smallest rectangle around others.
 *
 * @param {Rectangle[]} rectangles The others, each placed by its upper left corner.
 * @returns {Rectangle} The rectangle, placed the same way.
 */
export function around(rectangles) {
	const left = Math.min(...rectangles.map(({ x }) => x));
	const top = Math.min(...rectangles.map(({ y }) => y));

	return {
		x: left,
		y: top,
		width: Math.max(...rectangles.map(({ x, width }) => x + width)) - left,
		height: Math.max(...rectangles.map(({ y, height }) => y + height)) - top,
	};
}

/**
 * Returns a rectangle that is placed by its middle, placed by its upper left corner instead.
 *
 * @param {Rectangle} rectangle The rectangle.
 * @returns {Rectangle} The same rectangle.
 */
export const byCorner = ({ x, y, width, height }) => ({ x: x - width / 2, y: y - height / 2, width, height });
