import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { SHAPES } from '../../lib/pull-request/shapes.mjs';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { LINE, SHAPE_STYLE, drawShape, insetOf, renderShapes, sizeOfShape, textAreaOf } from './shapes.mjs';

/** Width of the text, in pixels. */
const TEXT = 156;

/** Width of each line of a tall box, and of the lowest box there is, in pixels. */
const HEIGHTS = { 'four lines': [150, 90, 156, 60], 'one line': [60] };

describe('the shapes', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage();
	});

	after(() => browser.close());

	const cases = Object.keys(SHAPES).flatMap((shape) =>
		Object.entries(HEIGHTS).map(([height, lines]) => ({ shape, height, lines })),
	);

	for (const { shape, height, lines } of cases) {
		it(`holds its text and is met by arrows on all four sides: ${shape} with ${height}`, async () => {
			const size = sizeOfShape(shape, TEXT, lines);
			const area = textAreaOf(shape, size, lines.length);
			const inset = insetOf(shape);
			const corners = lines.flatMap((width, row) => {
				const left = area.isCentred ? area.x - width / 2 : area.x;
				const top = area.y + row * LINE;

				return [left, left + width].flatMap((x) => [top, top + LINE].map((y) => [x, y]));
			});
			const [middleX, middleY] = [size.width / 2, size.height / 2];
			const sides = [
				[middleX, 0],
				[size.width - inset.right, middleY],
				[middleX, size.height - inset.bottom],
				[0, middleY],
			];

			await page.setContent(`<svg width="600" height="600">${drawShape(shape, size, 1)}</svg>`);

			const found = await page.evaluate(
				([texts, ends]) => {
					const outlines = [...document.querySelectorAll('.outline')];
					const at = ([x, y]) => new DOMPoint(x, y);
					const isInside = (point) => outlines.some((outline) => outline.isPointInFill(at(point)));
					const distanceTo = ([x, y]) =>
						Math.min(
							...outlines.flatMap((outline) => {
								const length = outline.getTotalLength();

								return Array.from({ length: 2000 }, (_, step) => {
									const point = outline.getPointAtLength((length * step) / 1999);

									return Math.hypot(point.x - x, point.y - y);
								});
							}),
						);

					return { outside: texts.filter((point) => !isInside(point)), gaps: ends.map(distanceTo) };
				},
				[corners, sides],
			);

			assert.deepEqual(found.outside, []);
			assert.ok(
				found.gaps.every((gap) => gap <= 1.5),
				`the outline is ${found.gaps.map((gap) => gap.toFixed(1))} pixels from its sides`,
			);
		});
	}
});

describe('renderShapes', () => {
	it('names each shape in use once', () => {
		const html = renderShapes([{ shape: 'database' }, { shape: 'cloud' }, { shape: 'database' }]);

		assert.equal(html.match(/<svg/g).length, 2);
		assert.ok(html.includes(SHAPES.database.name) && html.includes(SHAPES.cloud.name));
		assert.ok(SHAPE_STYLE.includes('.shapes'));
	});
});
