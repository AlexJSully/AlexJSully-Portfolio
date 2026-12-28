import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { DRAG, DRAG_BY_SHARE, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { openPage } from './browser.mjs';
import { followSteps, openingOf, visit } from './capture.mjs';
import { describeSetup, nameThings, placesOf } from './scene-setup.mjs';

let browser;
let server;

before(async () => {
	browser = await openTestBrowser();
	server = await serve((request, response) => {
		response.setHeader('content-type', 'text/html');
		response.end(mapPage({ camera: 40, builds: true }));
	});
});

after(async () => {
	await browser?.close();
	await server?.stop();
});

/** Opens the map in a scene, and returns what some work on it gives. */
async function onMap(setup, work = () => null, size = 'mobile') {
	const { page, close } = await openPage(browser, openingOf(size));

	try {
		await visit(page, server.url, setup);

		return await work(page);
	} finally {
		await close();
	}
}

describe('nameThings', () => {
	it('adds where the things are that a step names, and leaves every other step alone', () => {
		const click = { action: 'click', selector: 'button' };

		assert.deepEqual(nameThings([click, DRAG_BY_SHARE], THINGS), [click, DRAG_BY_SHARE]);
		assert.deepEqual(nameThings([DRAG], THINGS), [{ ...DRAG, at: "game.at('depot')", to: ["game.at('home')"] }]);
		assert.deepEqual(nameThings([{ ...DRAG, value: 'the home > the depot' }], THINGS)[0].to, [
			"game.at('home')",
			"game.at('depot')",
		]);
		assert.deepEqual(nameThings([DRAG]), [DRAG]);
	});
});

describe('a scene that is put in place', () => {
	it('starts with its stored values, runs its script, and waits until it is ready and still', async () => {
		const found = await onMap(
			{
				about: 'x',
				store: { seen: '1' },
				set: `let left = 5; game.start = localStorage.seen;
					const slide = setInterval(() => { left -= 1; game.look(left * 20); if (!left) clearInterval(slide); }, 60)`,
				ready: 'Boolean(game.start)',
				things: THINGS,
			},
			async (page) => ({
				places: await placesOf(page, THINGS),
				start: await page.evaluate(() => window.game.start),
			}),
		);

		assert.deepEqual(found, {
			places: { 'the depot': { x: 90, y: 120 }, 'the home': { x: 250, y: 420 } },
			start: '1',
		});
	});

	it('finds a thing as a point, a box or an element, and says why one has no place', async () => {
		const places = await onMap(undefined, (page) =>
			placesOf(page, {
				box: '({ x: 10, y: 20, width: 100, height: 40 })',
				element: 'document.querySelector("canvas")',
				gone: "game.at('shop')",
				far: '({ x: 900, y: 20 })',
				wrong: 'nothing.here',
			}),
		);

		assert.deepEqual(
			[places.box, places.element],
			[
				{ x: 60, y: 40 },
				{ x: 195, y: 422 },
			],
		);
		assert.match(places.gone.reason, /does not have it now/);
		assert.match(places.far.reason, /at 900, 20, outside the window of 390 by 844/);
		assert.match(places.wrong.reason, /nothing is not defined/);
	});

	it('says on which commit it could not be put in place, and why', async () => {
		await assert.rejects(onMap({ about: 'x', set: 'game.fly()', side: 'base' }), {
			isSetup: true,
			message: /could not be put in place on the base commit: `set` failed with ".*game\.fly is not a function"/,
		});
		await assert.rejects(
			onMap({
				about: 'x',
				set: 'let x = 0; setInterval(() => game.look((x += 9) % 99), 40)',
				things: THINGS,
			}),
			/its things still moved after 5 seconds/,
		);
	});

	it('lets a finger on a phone and a mouse on a desktop drag from one thing to another', async () => {
		const dragged = (page) =>
			followSteps(page, nameThings([DRAG], THINGS)).then(async (results) => ({
				status: results[0].status,
				...(await page.evaluate(() => ({
					hasRoad: window.game.hasRoad(),
					first: window.game.seen.find((type) => /start|down/.test(type)),
				}))),
			}));

		assert.deepEqual(await onMap(undefined, dragged), {
			status: 'passed',
			hasRoad: true,
			first: 'touchstart',
		});
		assert.deepEqual(await onMap(undefined, dragged, 'desktop'), {
			status: 'passed',
			hasRoad: true,
			first: 'mousedown',
		});
	});
});

describe('describeSetup', () => {
	it('says what both commits start from, and nothing without a scene', () => {
		assert.match(
			describeSetup({ about: 'A town with one depot.' }),
			/same made-up scene, .*: A town with one depot\.$/,
		);
		assert.equal(describeSetup(undefined), '');
	});
});
