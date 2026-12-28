import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { FILMED, PANE } from '../browser/record-scenes.mjs';
import { findElsewhere } from './try-screens.mjs';

const DESKTOP = { show: 'desktop', reason: 'x', isOnly: false };
const PHONE = { show: 'phone', reason: 'x', isOnly: false };

let browser;
let site;

before(async () => {
	browser = await openTestBrowser();
	// `/narrow` differs in windows up to 960 pixels wide, `/phone` up to 400, `/wide` from 1000, and `/same` nowhere.
	site = await serve((request, response) => {
		const [, side, page] = request.url.split('/');
		const widths = {
			narrow: 'max-width:960px',
			phone: 'max-width:400px',
			wide: 'min-width:1000px',
			same: 'max-width:1px',
		};

		response.setHeader('content-type', 'text/html');
		response.end(
			`<!doctype html><meta name="viewport" content="width=device-width"><style>@media(${widths[page]}){h1{background:${side === 'head' ? 'lime' : 'red'}}}</style><h1>Hello</h1>`,
		);
	});
});

after(async () => {
	await browser.close();
	await site.stop();
});

/** Finds where each page shows the change, on a screen and at a size. */
async function find(scenes, screen, size = FILMED) {
	const looks = scenes.map((scene, index) => {
		const on = (side) => ({ kind: 'page', title: 'x', url: `${site.url}/${side}/${scene.page}`, steps: [] });

		return { index, scene: { kind: 'ui', size: screen.show, ...scene }, base: on('base'), head: on('head') };
	});

	return Object.fromEntries(
		await findElsewhere(
			browser,
			looks,
			scenes.map((_, index) => index),
			screen,
			size,
		),
	);
}

describe('findElsewhere', () => {
	it('tries a smaller window on a desktop before a phone', async () => {
		assert.deepEqual(await find([{ page: 'narrow' }, { page: 'phone' }, { page: 'same' }], DESKTOP), {
			0: 'in a window of 960 by 640, which "compare":true gives a demo of that one scene',
			1: 'on a phone, with "size":"phone"',
		});
		assert.deepEqual(await find([{ page: 'narrow' }], DESKTOP, PANE), { 0: 'on a phone, with "size":"phone"' });
	});

	it('tries a desktop for a change that is shown on a phone, and never for a mobile app', async () => {
		assert.deepEqual(await find([{ page: 'wide' }], PHONE), { 0: 'on a desktop, with "size":"desktop"' });
		assert.deepEqual(await find([{ page: 'wide' }], { ...PHONE, isOnly: true }), {});
	});

	it('tries a scene on the other screen only on that of the pull request', async () => {
		const onPhone = (page) => ({ page, size: 'phone' });

		assert.deepEqual(await find([onPhone('narrow'), onPhone('phone')], DESKTOP), {
			0: 'in a window of 960 by 640, which "compare":true gives a demo of that one scene',
		});
		assert.deepEqual(await find([{ page: 'narrow', size: 'desktop' }], PHONE), { 0: 'on a phone' });
	});
});
