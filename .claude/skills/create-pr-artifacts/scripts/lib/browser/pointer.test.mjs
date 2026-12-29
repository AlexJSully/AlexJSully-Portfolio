import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { openPage } from './browser.mjs';
import { pointerOf } from './pointer.mjs';

let browser;

before(async () => {
	browser = await openTestBrowser();
});

after(() => browser?.close());

/** Presses, moves and lets go on a page, and returns what the page was told. */
async function eventsOn(mobile) {
	const { page, close } = await openPage(browser, { viewport: { width: 390, height: 600 }, mobile });

	try {
		await page.setContent('<meta name="viewport" content="width=device-width"><style>*{touch-action:none}</style>');
		await page.evaluate(() => {
			window.seen = [];

			for (const type of ['mousedown', 'mousemove', 'mouseup', 'touchstart', 'touchmove', 'touchend']) {
				addEventListener(type, (event) => {
					const { clientX, clientY } = event.changedTouches?.[0] ?? event;

					window.seen.push(`${type} ${clientX},${clientY}`);
				});
			}
		});

		const pointer = pointerOf(page);

		await pointer.down({ x: 50, y: 60 });
		await pointer.move({ x: 150, y: 160 });
		await pointer.up();

		return { seen: await page.evaluate(() => window.seen), isFinger: pointer.isFinger };
	} finally {
		await close();
	}
}

describe('pointerOf', () => {
	it('is a finger on a page that acts as a phone', async () => {
		assert.deepEqual(await eventsOn(true), {
			seen: ['touchstart 50,60', 'touchmove 150,160', 'touchend 150,160'],
			isFinger: true,
		});
	});

	it('is the mouse on any other page', async () => {
		assert.deepEqual(await eventsOn(false), {
			seen: ['mousemove 50,60', 'mousedown 50,60', 'mousemove 150,160', 'mouseup 150,160'],
			isFinger: false,
		});
	});
});
