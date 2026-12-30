import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { countPages, openTestBrowser, serve } from '../../test-support/browser.mjs';
import { DRAG, DRAG_BY_SHARE, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { openingOf } from './capture.mjs';
import { isAimed, requireSameScene, shiftOfView } from './same-start.mjs';
import { nameThings } from './scene-setup.mjs';

/** A page with a picture that its window shows only once it has scrolled. */
const belowTheFold = (
	text,
) => `<!doctype html><meta name="viewport" content="width=device-width"><p style="height:2000px">${text}</p>
	<div style="height:300px;background:linear-gradient(90deg,red,blue)"></div>`;

/** The map on both commits, by address. Only the camera of `moved` differs at the start. */
const PAGES = {
	'/moved/base': mapPage({ camera: 0 }),
	'/moved/head': mapPage({ camera: 60, builds: true }),
	'/same/base': mapPage(),
	'/same/head': mapPage({ builds: true, label: 'New' }),
	'/less/base': mapPage({ hasHome: false }),
	'/less/head': mapPage(),
	'/below/base': belowTheFold('A'),
	'/below/head': belowTheFold('B'),
	'/slider/base': '<input type="range" style="width:300px">',
	'/slider/head': '<input type="range" style="width:300px;accent-color:red">',
};

let browser;
let server;
let opened = 0;

before(async () => {
	browser = await openTestBrowser();
	server = await serve((request, response) => {
		opened += 1;
		response.setHeader('content-type', 'text/html');
		response.end(PAGES[request.url] ?? '');
	});
});

after(async () => {
	await browser?.close();
	await server?.stop();
});

/** Checks a page of the map with some steps, which name things when a scene is given. */
function check(page, steps, setup) {
	const urls = { base: `${server.url}/${page}/base`, head: `${server.url}/${page}/head` };
	const setups = setup && { base: { ...setup, side: 'base' }, head: { ...setup, side: 'head' } };

	return requireSameScene(browser, urls, { steps: nameThings(steps, setup?.things), setups }, openingOf('mobile'));
}

const scene = { about: 'A town', things: THINGS };

describe('requireSameScene', () => {
	it('refuses a drag by shares of a canvas that starts on something else on base', async () => {
		await assert.rejects(
			check('moved', [DRAG_BY_SHARE]),
			/^CliError: `drag canvas "23\.1%.*` does not touch the same thing on both commits: what is at 90, 120 differs between them in a window of 390×844/,
		);
	});

	it('refuses things that start elsewhere, unless the scene says why, and takes them once one view is set', async () => {
		await assert.rejects(
			check('moved', [DRAG], scene),
			/do not start from the same view.* in a window of 390×844\. "the depot" is at 90, 120 on base and at 150, 120 on head, 60 pixels apart/,
		);
		await check('moved', [DRAG], { ...scene, moved: 'The new camera leaves room for the buttons' });
		await check('moved', [DRAG], { ...scene, set: 'game.look(20)' });
	});

	it('refuses a thing that one commit does not have, and names it', async () => {
		await assert.rejects(
			check('less', [DRAG], scene),
			/"the home" on the base commit: the page does not have it now/,
		);
	});

	it('takes the same point of the same picture, and a slider that only looks different', async () => {
		await check('same', [DRAG_BY_SHARE]);
		await check('slider', [{ action: 'drag', selector: 'input', value: '50% > 90%' }]);
	});

	it('compares a picture that both pages have to scroll to', () =>
		check('below', [{ action: 'drag', selector: 'div', value: '20% > 80%' }]));

	it('keeps the view of the scene when a step stores a value', () =>
		check('moved', [{ action: 'store', value: 'seen=1' }, DRAG_BY_SHARE], { ...scene, set: 'game.look(20)' }));

	it('leaves no page open when one of them cannot open', async () => {
		const pages = countPages(browser, { failing: 3 });

		try {
			await assert.rejects(check('same', [DRAG_BY_SHARE]), /no room/);
			assert.equal(pages.open(), 0);
		} finally {
			pages.stop();
		}
	});

	it('opens nothing for steps that name only elements', async () => {
		opened = 0;
		await check('moved', [{ action: 'click', selector: 'button' }]);

		assert.equal(opened, 0);
	});
});

describe('shiftOfView', () => {
	const base = { depot: { x: 10, y: 10 }, home: { x: 90, y: 40 } };

	it('returns how far a view has moved as a whole', () => {
		assert.deepEqual(shiftOfView(base, { depot: { x: 40.4, y: 0 }, home: { x: 120, y: 30 } }), { x: 30, y: -10 });
	});

	it('returns nothing when the view stands, when only one thing has moved, or when there is one thing alone', () => {
		assert.equal(shiftOfView(base, base), undefined);
		assert.equal(shiftOfView(base, { ...base, home: { x: 190, y: 40 } }), undefined);
		assert.equal(shiftOfView({ depot: base.depot }, { depot: { x: 90, y: 10 } }), undefined);
		assert.equal(shiftOfView(base, { depot: { x: 90, y: 10 }, home: { x: 0, y: 0, reason: 'gone' } }), undefined);
	});
});

describe('isAimed', () => {
	it('tells steps that depend on where things are from those that find an element', () => {
		assert.ok(isAimed(nameThings([DRAG], THINGS)));
		assert.ok(isAimed([DRAG_BY_SHARE]));
		assert.ok(isAimed([{ action: 'click', selector: 'canvas#game' }]));
		assert.ok(!isAimed([{ action: 'drag', selector: '#card', value: '#list' }]));
		assert.ok(!isAimed([{ action: 'click', selector: 'role=button[name="Play"]' }]));
	});
});
