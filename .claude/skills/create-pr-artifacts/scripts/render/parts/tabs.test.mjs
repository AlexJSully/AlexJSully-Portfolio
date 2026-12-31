import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { TABS_STYLE, renderTabs } from './tabs.mjs';

const choiceOf = (count) =>
	renderTabs({
		name: 'state',
		noun: 'state',
		label: 'State to <compare>',
		tabs: Array.from({ length: count }, (_, index) => `The page of kind ${index + 1}<span>2 changes</span>`),
	});

const pageOf = (count) => {
	const { html, style } = choiceOf(count);

	return `<style>body{margin:0;height:3000px}main{max-width:1040px;margin:60px auto;padding:0 20px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}${TABS_STYLE}${style}</style><main>${html}</main>`;
};

describe('renderTabs', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		// Without motion, the row is at its place as soon as it scrolls.
		page = await browser.newPage({ reducedMotion: 'reduce' });
	});

	after(() => browser?.close());

	/** Shows a row of tabs in a window of a width. */
	async function open(count, width) {
		await page.setViewportSize({ width, height: 700 });
		await mountAsGitHub(page, pageOf(count));
	}

	/** Measures what a reader sees of the row. */
	const look = () =>
		page.locator('.strip').evaluate((strip) => {
			const list = strip.querySelector('.strip-list');
			const frame = list.getBoundingClientRect();
			const tabs = [...list.querySelectorAll('label')];
			const boxes = tabs.map((tab) => tab.getBoundingClientRect());
			const isIn = ({ left, right }) => left >= frame.left - 1 && right <= frame.right + 1;
			const isCut = ({ left, right }) =>
				(left < frame.right - 8 && right > frame.right + 8) ||
				(left < frame.left - 8 && right > frame.left + 8);

			return {
				rows: new Set(boxes.map(({ top }) => top)).size,
				isWhole: boxes.every(isIn),
				isPickedIn: isIn(boxes[tabs.findIndex((tab) => tab.querySelector('input').checked)]),
				isOneCut: boxes.some(isCut),
				// The browser of the tests hides every scrollbar, so its style is what can be read.
				bar: list.scrollWidth > list.clientWidth ? getComputedStyle(list, '::-webkit-scrollbar').height : null,
				at: getComputedStyle(strip.querySelector('.strip-at'), '::before').content.replaceAll('"', ''),
				isCounted: strip.querySelector('.strip-at').checkVisibility(),
				buttons: [...strip.querySelectorAll('.strip-go')]
					.filter((button) => button.checkVisibility())
					.map((button) => button.getAttribute('aria-disabled') === 'true'),
				page: [scrollX, scrollY, document.documentElement.scrollWidth - innerWidth],
			};
		});

	for (const width of [1440, 1000, 390]) {
		it(`scrolls eight tabs in one row inside itself, and shows that it does, at ${width}`, async () => {
			await open(8, width);

			const { bar, ...first } = await look();

			assert.deepEqual(first, {
				rows: 1,
				isWhole: false,
				isPickedIn: true,
				isOneCut: true,
				at: 'State 1 of 8',
				isCounted: true,
				buttons: [true, false],
				page: [0, 0, 0],
			});
			assert.equal(bar, '10px');
		});

		it(`brings every tab into view with the arrow keys, and never moves the page, at ${width}`, async () => {
			await open(8, width);
			await page.locator('#state-1').focus();
			await page.evaluate(() => scrollTo(0, 20));

			for (let number = 2; number <= 8; number += 1) {
				await page.keyboard.press('ArrowRight');

				const { at, isPickedIn, page: place } = await look();

				assert.deepEqual([at, isPickedIn, place], [`State ${number} of 8`, true, [0, 20, 0]]);
			}

			await page.waitForFunction(
				() => document.querySelector('.strip-go:last-child').getAttribute('aria-disabled') === 'true',
			);
			assert.deepEqual((await look()).buttons, [false, true]);
		});

		it(`goes from one end to the other with its buttons, at ${width}`, async () => {
			await open(8, width);

			for (const [name, atEnd] of [
				['Show more states', [false, true]],
				['Show earlier states', [true, false]],
			]) {
				for (let press = 0; press < 12 && String((await look()).buttons) !== String(atEnd); press += 1) {
					await page.getByRole('button', { name }).press('Enter');
					await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 20))));
				}

				assert.deepEqual((await look()).buttons, atEnd, name);
			}

			assert.equal((await look()).at, 'State 1 of 8');
		});

		it(`shows two tabs whole, without buttons, a scrollbar or a count, at ${width}`, async () => {
			await open(2, width);

			const { rows, isWhole, bar, isCounted, buttons } = await look();

			assert.deepEqual(
				{ rows, isWhole, bar, isCounted, buttons },
				{ rows: 1, isWhole: true, bar: null, isCounted: false, buttons: [] },
			);
		});
	}

	for (const colorScheme of ['light', 'dark']) {
		it(`fades the button that leads nowhere, which stays so under the pointer, in ${colorScheme}`, async () => {
			await page.emulateMedia({ colorScheme });
			await open(8, 1000);

			const [earlier, more] = ['Show earlier states', 'Show more states'].map((name) =>
				page.getByRole('button', { name }),
			);
			const styleOf = (button) =>
				button.evaluate((element) => {
					const { opacity, cursor, borderColor, backgroundColor } = getComputedStyle(element);

					return { opacity, cursor, borderColor, backgroundColor };
				});
			const off = await styleOf(earlier);

			assert.deepEqual([off.opacity, off.cursor], ['0.4', 'not-allowed']);
			assert.equal((await styleOf(more)).opacity, '1');

			await earlier.hover({ force: true });
			assert.deepEqual(await styleOf(earlier), off);

			await more.click();
			await page.waitForFunction(() => getComputedStyle(document.querySelector('.strip-go')).opacity === '1');
		});
	}

	it('either shows all tabs or cuts one off, whatever the width and the number', async () => {
		for (const count of [3, 4, 5, 6, 7]) {
			await open(count, 390);

			for (let width = 340; width <= 1200; width += 20) {
				await page.setViewportSize({ width, height: 700 });

				const { isWhole, isOneCut, buttons, page: place } = await look();

				assert.equal(buttons.length, isWhole ? 0 : 2, `${count} tabs at ${width}`);
				assert.notEqual(isWhole, isOneCut, `${count} tabs at ${width}`);
				assert.equal(place[2], 0, `${count} tabs at ${width} make the page scroll`);
			}
		}
	});

	it('names the choice, and starts with the first', () => {
		const { html } = choiceOf(3);

		assert.match(html, /<legend class="sr">State to &lt;compare&gt;<\/legend>/);
		assert.equal(html.match(/ checked/g).length, 1);
		assert.match(html, /id="state-1" autocomplete="off" checked/);
	});
});
