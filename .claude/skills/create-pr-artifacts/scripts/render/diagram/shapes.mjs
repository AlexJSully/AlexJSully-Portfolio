// Draws the outline of each kind of box, and says how much room its text needs. Every outline fills its box.
import { SHAPES } from '../../lib/pull-request/shapes.mjs';
import { escapeHtml } from '../text/html.mjs';

/** Height of a line of text, and the space between an outline and its text, in pixels. */
export const LINE = 16;
const PADDING = 11;

/** The most of a diamond's width that a line of its text takes. */
const DIAMOND_SHARE = 0.6;

/** How far a cloud's bumps stand out, and about how wide each is, in pixels. */
const BUMP = 11;
const BUMP_WIDTH = 34;

/** Shortens a coordinate to one decimal. */
export const round = (value) => Math.round(value * 10) / 10;

/** Returns a line of an outline that takes the colour of the change. */
const path = (d) => `<path class="outline" d="${d}"/>`;

/** Returns a line inside an outline. */
const detail = (d) => `<path class="stroke" d="${d}"/>`;

const box = (width, height, radius, x = 0, y = 0) =>
	`<rect class="outline" x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="${radius}"/>`;
const dot = (x, y, radius = 1.6) => `<circle class="dot" cx="${round(x)}" cy="${round(y)}" r="${radius}"/>`;

/** Returns arcs of equal width along one side, of an odd number so that the middle one reaches the edge of the box. */
function bumps(length, stepX, stepY) {
	const count = Math.max(1, Math.round((length / BUMP_WIDTH - 1) / 2) * 2 + 1);
	const chord = length / count;
	const radius = round((chord ** 2 / 4 + BUMP ** 2) / (2 * BUMP));
	const isLarge = BUMP > chord / 2 ? 1 : 0;

	return `a${radius} ${radius} 0 ${isLarge} 1 ${round(chord * stepX)} ${round(chord * stepY)}`.repeat(count);
}

/** Returns the outline of a sheet of paper with a wavy lower edge, whose middle is 7 pixels above its lowest corner. */
function sheet(x, y, width, height) {
	const low = y + height - 7;

	return path(
		`M${round(x)} ${round(y)}h${round(width)}V${round(low)}C${round(x + width * 0.7)} ${round(low - 12)} ${round(x + width * 0.3)} ${round(low + 12)} ${round(x)} ${round(low)}Z`,
	);
}

/**
 * How a shape is drawn.
 *
 * @typedef {object} Drawing
 * @property {{ top?: number, right?: number, bottom?: number, left?: number }} [room] Space its outline takes beside
 *     the usual padding.
 * @property {{ right?: number, bottom?: number }} [inset] How far the middle of a side is inside the box, which is
 *     where an arrow meets it.
 * @property {(width: number, height: number, names: number) => string} draw Draws it as SVG from the point 0,0.
 *     `names` is the number of lines in its name.
 */

/** @type {Record<string, Drawing>} */
const DRAWINGS = {
	process: { draw: (w, h) => box(w, h, 8) },
	function: {
		room: { left: 7, right: 7 },
		draw: (w, h) => box(w, h, 2) + detail(`M8 0V${round(h)}M${round(w - 8)} 0V${round(h)}`),
	},
	module: {
		room: { left: 8 },
		draw: (w, h) => box(w, h, 2) + box(14, 7, 1, -5, 9) + box(14, 7, 1, -5, 21),
	},
	object: {
		room: { bottom: 7 },
		draw: (w, h, names) => {
			const y = PADDING + names * LINE - 3;

			return box(w, h, 0) + detail(`M0 ${y}H${round(w)}`);
		},
	},
	decision: {
		draw: (w, h) =>
			path(`M${round(w / 2)} 0L${round(w)} ${round(h / 2)}L${round(w / 2)} ${round(h)}L0 ${round(h / 2)}Z`),
	},
	database: {
		room: { top: 13, bottom: 7 },
		draw: (w, h) => {
			const arc = (sweep, dx) => `a${round(w / 2)} 8 0 0 ${sweep} ${round(dx)} 0`;

			return path(`M0 8${arc(1, w)}V${round(h - 8)}${arc(1, -w)}Z`) + detail(`M0 8${arc(0, w)}`);
		},
	},
	disk: {
		room: { left: 8, right: 12 },
		inset: { right: 10 },
		draw: (w, h) => {
			const arc = (sweep, dy) => `a10 ${round(h / 2)} 0 0 ${sweep} 0 ${round(dy)}`;

			return path(`M10 0H${round(w)}${arc(0, h)}H10${arc(1, -h)}Z`);
		},
	},
	document: { room: { bottom: 10 }, inset: { bottom: 7 }, draw: (w, h) => sheet(0, 0, w, h) },
	documents: {
		room: { top: 8, right: 8, bottom: 10 },
		inset: { bottom: 7 },
		draw: (w, h) => sheet(8, 0, w - 8, h - 8) + sheet(4, 4, w - 8, h - 8) + sheet(0, 8, w - 8, h - 8),
	},
	queue: {
		room: { left: 6, right: 16 },
		draw: (w, h) => {
			const arc = (sweep, dy) => `a9 ${round(h / 2)} 0 0 ${sweep} 0 ${round(dy)}`;

			return path(`M9 0H${round(w - 9)}${arc(1, h)}H9${arc(1, -h)}Z`) + detail(`M${round(w - 9)} 0${arc(0, h)}`);
		},
	},
	server: {
		room: { top: 21 },
		draw: (w, h) => {
			const unit = (y) => detail(`M${round(w * 0.55)} ${y}H${round(w - 9)}`) + dot(10, y) + dot(17, y);

			return box(w, h, 3) + detail(`M0 11H${round(w)}M0 22H${round(w)}`) + unit(5.5) + unit(16.5);
		},
	},
	cloud: {
		room: { top: 9, right: 9, bottom: 9, left: 9 },
		draw: (w, h) => {
			const [across, down] = [w - BUMP * 2, h - BUMP * 2];

			return path(
				`M${BUMP} ${BUMP}${bumps(across, 1, 0)}${bumps(down, 0, 1)}${bumps(across, -1, 0)}${bumps(down, 0, -1)}Z`,
			);
		},
	},
	gateway: {
		room: { left: 12, right: 12 },
		draw: (w, h) => {
			const [right, middle] = [round(w - 16), round(h / 2)];

			return path(`M16 0H${right}L${round(w)} ${middle}L${right} ${round(h)}H16L0 ${middle}Z`);
		},
	},
	screen: {
		room: { top: 13 },
		draw: (w, h) => box(w, h, 6) + detail(`M0 14H${round(w)}`) + dot(9, 7) + dot(16, 7) + dot(23, 7),
	},
	person: {
		room: { top: 24 },
		draw: (w, h) => {
			// The shoulders end above the middle of a low box, where an arrow meets its side.
			const side = round(Math.min(42, h / 2));

			return (
				path(
					`M0 ${round(h)}V${side}Q0 24 18 24H${round(w - 18)}Q${round(w)} 24 ${round(w)} ${side}V${round(h)}Z`,
				) + `<circle class="outline" cx="${round(w / 2)}" cy="12" r="12"/>`
			);
		},
	},
};

/** Returns the height of a diamond in which every line of text is inside the slanted sides. */
function heightOfDiamond(width, lines) {
	const middle = lines.length / 2;
	const heights = lines.map((line, index) => {
		const reach = Math.max(Math.abs(middle - index), Math.abs(middle - index - 1)) * LINE;

		return (reach * 2) / (1 - line / width);
	});

	return Math.ceil(Math.max(...heights));
}

/**
 * Returns the least size of a box.
 *
 * @param {string} shape Its shape.
 * @param {number} textWidth Width that its text may take.
 * @param {number[]} lines Width of each line of its text.
 * @returns {{ width: number, height: number }} The size in pixels.
 */
export function sizeOfShape(shape, textWidth, lines) {
	if (shape === 'decision') {
		const width = Math.round(textWidth / DIAMOND_SHARE);

		return { width, height: heightOfDiamond(width, lines) };
	}

	const { top = 0, right = 0, bottom = 0, left = 0 } = DRAWINGS[shape].room ?? {};

	return {
		width: textWidth + PADDING * 2 + left + right,
		height: lines.length * LINE + PADDING * 2 - 4 + top + bottom,
	};
}

/**
 * Returns where the text of a box starts. That of a decision is centred.
 *
 * @param {string} shape Its shape.
 * @param {{ width: number, height: number }} size Its size.
 * @param {number} rows How many lines of text it has.
 * @returns {{ x: number, y: number, isCentred: boolean }} The upper left corner, or the middle of the upper edge.
 */
export function textAreaOf(shape, { width, height }, rows) {
	const { top = 0, left = 0 } = DRAWINGS[shape].room ?? {};

	return shape === 'decision'
		? { x: width / 2, y: (height - rows * LINE) / 2, isCentred: true }
		: { x: PADDING + left, y: PADDING + top - 3, isCentred: false };
}

/**
 * Returns how far inside its box the middle of a side is, which is where an arrow meets it.
 *
 * @param {string} shape The shape.
 * @returns {{ right: number, bottom: number }} The distances in pixels.
 */
export const insetOf = (shape) => ({ right: 0, bottom: 0, ...DRAWINGS[shape].inset });

/**
 * Draws the outline of a box.
 *
 * @param {string} shape Its shape.
 * @param {{ width: number, height: number }} size Its size.
 * @param {number} names How many lines its name has.
 * @returns {string} SVG, from the point 0,0.
 */
export const drawShape = (shape, { width, height }, names) => DRAWINGS[shape].draw(width, height, names);

/** Style of the outlines, and of the list that names them. */
export const SHAPE_STYLE = `
.outline{fill:var(--card);stroke:var(--muted);stroke-width:1}
.stroke{fill:none;stroke:var(--muted);stroke-width:1}
.dot{fill:var(--muted)}
.shapes{gap:4px 14px;margin:10px 0 0;font-size:13px;color:var(--muted)}
.shapes span{display:inline-flex;align-items:center;gap:6px}
.shapes svg{flex:none}
.shapes :is(.outline,.stroke){stroke-width:3.5}
`;

/**
 * Names each shape that some diagrams use, beside a small picture of it.
 *
 * @param {{ shape: string }[]} nodes The boxes.
 * @returns {string} HTML.
 */
export function renderShapes(nodes) {
	const used = Object.keys(SHAPES).filter((shape) => nodes.some((node) => node.shape === shape));
	const items = used.map(
		(shape) =>
			`<span><svg viewBox="-8 -3 106 66" width="29" height="18" aria-hidden="true">${drawShape(shape, { width: 90, height: 60 }, 1)}</svg>${escapeHtml(SHAPES[shape].name)}</span>`,
	);

	return `<p class="row shapes"><strong>Shapes</strong>${items.join('')}</p>`;
}
