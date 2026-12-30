import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { pageProblems } from '../../lib/core/text/guard.mjs';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { assertClear } from '../../test-support/contrast.mjs';
import { ARCHITECTURE } from '../../test-support/forms.mjs';
import { PULL } from '../../test-support/pull-request.mjs';
import { renderArchitecture } from './architecture.mjs';

const DATA = {
	title: 'Search moves to a worker',
	summary: 'The page no longer blocks.',
	before: {
		nodes: [
			{ id: 'a', label: 'Page', shape: 'screen', kind: 'context' },
			{ id: 'b', label: 'Inline search', shape: 'function', kind: 'removed' },
		],
		edges: [{ from: 'a', to: 'b' }],
		points: ['Runs on `main` thread'],
	},
	after: {
		nodes: [
			{ id: 'a', label: 'Page', shape: 'screen', kind: 'context' },
			{ id: 'b', label: 'Worker', shape: 'process', kind: 'new' },
		],
		edges: [{ from: 'a', to: 'b' }],
		points: [],
	},
	walk: [
		{ title: 'Ask', from: 'a', to: 'b', before: 'Waits.', after: 'Goes on.' },
		{ title: 'Answer', from: 'b', to: 'a', before: 'Returns.', after: 'Returns.' },
	],
	data: { skip: 'The same data goes to the same places.' },
};

describe('renderArchitecture', () => {
	const html = renderArchitecture(PULL, DATA);

	it('can be published', () => assert.deepEqual(pageProblems(html), []));

	it('compares before with after, each with its own arrow heads', () => {
		assert.match(html, /shot--before">.*id="parts-before-tip".*shot--after">.*id="parts-after-tip"/);
		assert.match(html, /value="split" autocomplete="off" checked/);
		assert.match(html, /Runs on <code translate="no">main<\/code> thread/);
	});

	it('says what replaced a part, instead of calling it removed while it is still there', () => {
		assert.match(html, /class="mark"[^>]*>Replaced by Worker</);
		assert.match(html, /class="mark"[^>]*>Replaces Inline<\/text><text class="mark"[^>]*>search</);
		assert.match(html, /Removed or replaced by this PR/);
	});

	it('opens with what holds before and after, ahead of the diagram, and lists what changes beside it', () => {
		assert.match(
			html,
			/<h2>What is different<\/h2>[\s\S]*<h3>Before<\/h3>[\s\S]*How the parts connect[\s\S]*<h3>What changes<\/h3>/,
		);
	});

	it('explains only the kinds in use', () => {
		assert.match(html, /key--removed/);
		assert.ok(!/<span class="key key--changed">/.test(html));
	});

	it('marks where the data starts and ends, and shows both above the diagram, only where the form names them', () => {
		const withEnds = { ...ARCHITECTURE, data: { ...ARCHITECTURE.data, ends: { start: 'a', end: 'b' } } };
		const page = renderArchitecture(PULL, withEnds);
		const without = renderArchitecture(PULL, ARCHITECTURE);

		assert.deepEqual(pageProblems(page), []);
		assert.match(page, /class="end"[^>]*>▶ Start<[\s\S]*class="end"[^>]*>■ End</);
		assert.match(page, /<h3>What goes in <span>A<\/span>[\s\S]*What comes out after <span>B<\/span>/);
		assert.match(page, /\(function, the start, added by this PR\)/);
		assert.ok(!/Start|What goes in|class="ends"|\.ends\{/.test(without));
	});

	it('compares the data itself, and marks each line that only one side has', () => {
		const { data } = ARCHITECTURE;
		const [first, second] = data.after.nodes;
		const edges = [{ from: 'a', to: 'b' }];
		const changed = {
			...data,
			before: { ...data.before, edges },
			after: { edges, nodes: [first, { ...second, sample: ['saved: no'] }] },
			records: undefined,
		};
		const page = renderArchitecture(PULL, { ...ARCHITECTURE, data: changed });
		const [, before, after] = page.split(/id="data-(?:before|after)-tip"/);

		assert.deepEqual(pageProblems(page), []);
		assert.match(before, /class="data data--removed"[^>]*>−\u00a0saved:\u00a0yes</);
		assert.match(after, /class="data data--added"[^>]*>\+\u00a0saved:\u00a0no</);
		assert.match(page, /Made-up data<\/span> <span>The data in the boxes shows what the change does to it/);
		assert.ok(!page.includes('What changes in the data'));
	});

	it('says as text what both diagrams of the data show, with the same marks on the lines', () => {
		const { data } = ARCHITECTURE;
		const [first, second] = data.after.nodes;
		const nodes = [first, { ...second, sample: ['saved: no'] }];
		const page = renderArchitecture(PULL, { ...ARCHITECTURE, data: { ...data, after: { ...data.after, nodes } } });
		const [, card] = page.split('<h2>How the data flows</h2>');
		const [before, after] = card.split('</section>')[0].split('<details class="as-text">').slice(1);

		assert.match(before, /<pre class="sample" translate="no"> {2}name: sam<\/pre>/);
		assert.match(before, /<pre class="sample" translate="no"><span class="removed">− saved: yes<\/span><\/pre>/);
		assert.match(after, /<pre class="sample" translate="no"><span class="added">\+ saved: no<\/span><\/pre>/);
	});

	it('says what the signs mean for a line that moved too', () => {
		const page = renderArchitecture(PULL, ARCHITECTURE);

		assert.match(page, /A line with − is gone or moved, and one with \+ is new or moved\./);
	});

	it('shows recorded records after the diagram of the data, before the fields', () => {
		const recorded = {
			html: '<section>Recorded</section>',
			added: '<p>Added</p>',
			style: '.lane{}',
			notes: ['A note.'],
		};
		const page = renderArchitecture(PULL, ARCHITECTURE, recorded);

		assert.match(
			page,
			/How the data flows[\s\S]*<section>Recorded<\/section>[\s\S]*What changes in the data[\s\S]*<p>Added<\/p>[\s\S]*A note\./,
		);
		assert.match(page, /\.lane\{\}/);
	});

	it('shows how data flows only when there is any', () => {
		const full = renderArchitecture(PULL, ARCHITECTURE);

		assert.deepEqual(pageProblems(full), []);
		assert.match(full, /How the data flows[\s\S]*id="data-before-tip"[\s\S]*~ Renamed/);
		assert.ok(!html.includes('How the data flows'));
	});
});

describe('the page in use', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		// Without motion, the page is at its place as soon as it scrolls.
		page = await browser.newPage({ reducedMotion: 'reduce' });
		await page.setContent(renderArchitecture(PULL, ARCHITECTURE));
	});

	after(() => browser.close());

	const shown = (view) =>
		page.locator(`.focus:has([name=${view}]) .about:not(.about--none) h3:visible`).allTextContents();

	/** Picks a step, a part or the whole, whose radio button is behind its label. */
	const pick = (id) => page.locator(`label:has(#${id})`).click();

	it('explains the part that is clicked, and lets go of it on a second click', async () => {
		const part = page.locator('.focus:has([name=parts]) .shot--after .n0');

		await part.click();
		assert.match((await shown('parts')).join(), /^A /);
		await part.click();
		assert.deepEqual(await shown('parts'), []);
	});

	it('walks forward to the last step and back to the whole diagram, and leaves the other one alone', async () => {
		const [back, next] = await page.locator('.viewer:has([name=data]) .moves .move').all();

		await next.click();
		assert.match((await shown('data')).join(), /Step 1 of 2/);
		await next.click();
		await next.click();
		assert.match((await shown('data')).join(), /Step 2 of 2/);
		await back.click();
		assert.match((await shown('data')).join(), /Step 1 of 2/);
		await back.click();
		await back.click();
		assert.deepEqual(await shown('data'), []);
		assert.ok(await page.locator('#data-none').isChecked());
		assert.deepEqual(await shown('parts'), []);
	});

	it('moves the data along with a step that belongs to it, and lets go of it on one that does not', async () => {
		const [back, next] = await page.locator('.viewer:has([name=parts]) .moves .move').all();

		await pick('parts-none');
		await page.evaluate(() => scrollTo(0, 0));
		await next.click();
		assert.match((await shown('data')).join(), /Step 2 of 2 Save/);
		assert.equal(await page.locator('.focus:has([name=data]) .abouts').getAttribute('aria-live'), 'off');
		assert.ok(
			(await page.locator('#data-1').evaluate((radio) => radio.closest('.focus').getBoundingClientRect().top)) >
				(await page.evaluate(() => innerHeight / 2)),
			'the page went to the data by itself',
		);
		await next.click();
		assert.match((await shown('parts')).join(), /Step 2 of 2 Answer/);
		assert.deepEqual(await shown('data'), []);
		await back.click();
		assert.match((await shown('data')).join(), /Step 2 of 2 Save/);
	});

	it('lets go of the data when a part or the whole is picked', async () => {
		const next = page.locator('.viewer:has([name=parts]) .move--next');

		for (const letGo of [
			() => page.locator('.focus:has([name=parts]) .shot--after .n0').click(),
			() => pick('parts-2'),
			() => pick('parts-none'),
		]) {
			await pick('parts-none');
			await next.click();
			assert.equal((await shown('data')).length, 1);
			await letGo();
			assert.deepEqual(await shown('data'), []);
		}
	});

	it('announces what a reader picks in the data, after the parts moved it in silence', async () => {
		const live = () => page.locator('.focus:has([name=data]) .abouts').getAttribute('aria-live');

		for (const choose of [
			() => page.locator('.focus:has([name=data]) .shot--after .n0').click(),
			() => pick('data-none'),
		]) {
			await pick('parts-none');
			await pick('parts-0');
			assert.equal(await live(), 'off');
			await choose();
			assert.equal(await live(), 'polite');
		}
	});

	it('goes to the data only when its button is pressed', async () => {
		await pick('parts-0');
		await page.getByRole('button', { name: 'See it in the data diagram' }).click();

		assert.equal(await page.evaluate(() => document.activeElement.id), 'data-1');
		assert.equal(await page.locator('.focus:has([name=data]) .abouts').getAttribute('aria-live'), 'polite');
		assert.ok(
			await page.locator('.focus:has([name=data]) .shot--after .link.e0').evaluate((arrow) => {
				const { top, bottom } = arrow.getBoundingClientRect();

				return top >= 0 && bottom <= innerHeight;
			}),
		);
	});

	/** An architecture whose diagrams are taller than a window, with a long text on one step. */
	const TALL = (() => {
		const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
		const side = {
			nodes: ids.map((id) => ({
				id,
				label: `Part ${id}`,
				shape: 'process',
				kind: 'context',
				sample: Array.from({ length: 6 }, (_, line) => `${id}${line}: 1`),
			})),
			edges: ids.slice(1).map((id, index) => ({ from: ids[index], to: id, label: 'data' })),
			points: [],
		};
		const walk = side.edges.map(({ from, to }, index) => ({
			title: `Step to ${to}`,
			from,
			to,
			before: index === 3 ? 'Waits for every one of them. '.repeat(12) : 'Waits.',
			after: 'Goes on.',
			dataStep: index + 1,
		}));

		return {
			...ARCHITECTURE,
			before: side,
			after: side,
			walk,
			data: { summary: 'x', before: side, after: side, walk },
		};
	})();

	for (const [width, height] of [
		[1880, 1280],
		[1440, 800],
		[900, 800],
		[390, 844],
	]) {
		it(`never moves the page or the bar when something is picked, and shows what was picked, at ${width} by ${height}`, async () => {
			await page.setViewportSize({ width, height });
			await page.setContent(renderArchitecture(PULL, TALL));

			for (const view of ['parts', 'data']) {
				const viewer = page.locator(`.viewer:has([name=${view}])`);
				const moves = viewer.locator('.moves .move');

				await viewer.evaluate((element) => element.scrollIntoView({ block: 'start' }));

				const place = () =>
					viewer.evaluate((element) => {
						const { top, left } = element.querySelector('.move--next').getBoundingClientRect();

						return { top, left, page: scrollY };
					});
				const start = await place();
				const isShown = (selector) =>
					viewer.locator(selector).evaluate((element) => {
						const box = element.getBoundingClientRect();
						const frame = element.closest('.compare-view').getBoundingClientRect();

						return box.top >= frame.top && box.bottom <= frame.bottom && frame.top >= 0;
					});

				for (const index of TALL.walk.keys()) {
					await moves.last().click();
					assert.deepEqual(await place(), start, `${view}, Next ${index + 1}`);
					assert.ok(await isShown(`.shot--after .link.e${index}`), `${view}, arrow ${index + 1}`);
				}

				// A script picks here, because a click of Playwright scrolls the page to the button first.
				const choose = (id) => page.locator(`#${id}`).evaluate((radio) => radio.click());

				await choose(`${view}-0`);
				assert.ok(await isShown('.shot--after .link.e0'), `${view}, back at the first arrow`);
				await choose(`${view}-${TALL.walk.length + 8}`);
				assert.ok(await isShown('.shot--after .n8'), `${view}, the last box`);
				await choose(`${view}-none`);
				assert.deepEqual(await place(), start, view);
			}
		});

		it(`keeps only the bar in view, which covers nothing that is picked, and shows the start of its text, at ${width} by ${height}`, async () => {
			await page.setViewportSize({ width, height });
			await page.setContent(renderArchitecture(PULL, TALL));

			const viewer = page.locator('.viewer').first();

			await viewer.evaluate((element) => element.scrollIntoView({ block: 'start' }));
			await viewer.locator('.move--next').click();

			const { sticky, bar, frame, text } = await viewer.evaluate((element) => {
				const boxOf = (selector) => element.querySelector(selector).getBoundingClientRect();
				const tools = element.querySelector('.tools');

				return {
					sticky: [...element.querySelectorAll('*')]
						.filter((item) => getComputedStyle(item).position === 'sticky')
						.filter((item) => !item.closest('.tools, .compare'))
						.map(({ className }) => className),
					// What stays in view once the page has scrolled past the start of the bar.
					bar: tools.offsetHeight + Number.parseFloat(getComputedStyle(tools).top),
					frame: boxOf('.compare-view'),
					text: boxOf('.about--0 h3'),
				};
			});

			assert.deepEqual(sticky, []);
			assert.equal(bar, 50);
			assert.ok(frame.top >= bar && frame.height >= height / 2, `the diagram has ${frame.height} of ${height}`);
			assert.ok(text.bottom < height, `the text starts at ${text.top} of ${height}`);
			assert.equal(
				await viewer.locator('.at').evaluate((at) => getComputedStyle(at, '::before').content),
				'"1 of 8"',
			);
		});

		it(`gives a text only the room that it needs, unless it is beside the diagram, at ${width} by ${height}`, async () => {
			await page.setViewportSize({ width, height });
			await page.setContent(renderArchitecture(PULL, TALL));

			const focus = page.locator('.focus').first();
			const measure = () =>
				focus.evaluate((element) => {
					const [frame, text, about] = ['.compare', '.abouts', '.about--1'].map((selector) =>
						element.querySelector(selector).getBoundingClientRect(),
					);

					return {
						isBeside: text.left > frame.right,
						frame: frame.height,
						text: text.height,
						about: about.height,
					};
				});

			await page.locator('#parts-1').evaluate((radio) => radio.click());

			const { isBeside, frame, text, about } = await measure();

			assert.equal(isBeside, width > 1400);
			assert.equal(text, isBeside ? frame : about);
		});

		it(`keeps the ways to compare in view at the end of each diagram, and changes that one alone, at ${width} by ${height}`, async () => {
			await page.setViewportSize({ width, height });
			await page.setContent(renderArchitecture(PULL, TALL));

			const [parts, data] = await page.locator('.viewer').all();
			const areasOf = (viewer) =>
				viewer.locator('.panes').evaluate((panes) => getComputedStyle(panes).gridTemplateAreas);
			const before = await areasOf(parts);

			await data.locator('.compare').evaluate((element) => element.scrollIntoView({ block: 'end' }));

			for (const name of ['Curtain', 'Onion skin', 'Split']) {
				const label = data.locator('.tools label', { hasText: name });

				assert.ok(
					await label.evaluate((element) => {
						const { left, width: wide, top, height: high } = element.getBoundingClientRect();

						return element.contains(document.elementFromPoint(left + wide / 2, top + high / 2));
					}),
					`${name} is covered or out of view`,
				);
				await label.click();
			}

			await data.locator('.tools label', { hasText: 'Curtain' }).click();
			assert.equal(await areasOf(parts), before);
			assert.notEqual(await areasOf(data), before);
		});
	}

	/** An architecture whose parts take much room beside each other. */
	const WIDE = (() => {
		const wide = ['c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({ id, label: id, shape: 'module', kind: 'context' }));
		const spread = (side) => ({
			...side,
			nodes: [...side.nodes, ...wide],
			edges: [...side.edges, ...wide.map(({ id }) => ({ from: id, to: 'b' })), { from: 'b', to: 'a' }],
		});

		return { ...ARCHITECTURE, before: spread(ARCHITECTURE.before), after: spread(ARCHITECTURE.after) };
	})();

	it('puts before and after side by side wherever a diagram has the room, whatever the other one needs', async () => {
		const tops = (view) =>
			Promise.all(
				['before', 'after'].map(async (side) => {
					const shot = page.locator(`.focus:has([name=${view}]) .shot--${side}`);

					return (await shot.boundingBox()).y;
				}),
			);

		await page.setViewportSize({ width: 1280, height: 720 });
		await page.setContent(renderArchitecture(PULL, WIDE));

		const [parts, data] = [await tops('parts'), await tops('data')];

		assert.notEqual(parts[0], parts[1]);
		assert.equal(data[0], data[1]);
	});

	it('covers no button of the bar on a phone, and keeps one row of it in view', async () => {
		await page.setViewportSize({ width: 390, height: 700 });
		await page.setContent(renderArchitecture(PULL, WIDE));

		const viewer = page.locator('.viewer:has([name=parts])');
		const covered = () =>
			viewer.locator('.tools :is(button, label)').evaluateAll((all) =>
				all
					.filter((button) => {
						const { left, top, width, height } = button.getBoundingClientRect();
						const hit = document.elementFromPoint(left + width - 3, top + height / 2);

						return !button.contains(hit);
					})
					.map((button) => button.textContent),
			);

		await viewer.evaluate((element) => scrollTo(0, scrollY + element.getBoundingClientRect().top - 20));
		assert.deepEqual(await covered(), []);

		await viewer.evaluate((element) => scrollTo(0, scrollY + element.getBoundingClientRect().top + 200));
		const bottom = (selector) =>
			viewer.locator(selector).evaluate((element) => Math.round(element.getBoundingClientRect().bottom));

		assert.ok((await bottom('.tools')) <= 50, `the bar ends at ${await bottom('.tools')}`);
		assert.ok((await bottom('.moves')) > 20, 'the steps stay in view');
	});

	it('draws a diagram at its full size on a narrow page, where its frame scrolls and the page does not', async () => {
		await page.setViewportSize({ width: 320, height: 700 });
		await page.setContent(renderArchitecture(PULL, WIDE));

		const drawings = await page
			.locator('.drawing:visible')
			.evaluateAll((all) =>
				all.map((drawing) => [drawing.getBoundingClientRect().width, drawing.viewBox.baseVal.width]),
			);

		assert.ok(drawings.some(([, full]) => full > 320));

		for (const [drawn, full] of drawings) {
			assert.equal(drawn, full);
		}

		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
	});

	/**
	 * Counts, in each drawing, the words that cover the name of the boundary, the arrows drawn over it, and the points of
	 * arrows behind a box. Runs in the page.
	 */
	const countFaults = (drawings) =>
		drawings.map((drawing) => {
			const boxOf = (element) => element.getBoundingClientRect();
			const holds = ({ left, right, top, bottom }, { x, y }) =>
				x > left + 1 && x < right - 1 && y > top + 1 && y < bottom - 1;
			const text = [...drawing.querySelectorAll('text')].find(
				({ textContent }) => textContent === 'Network of the company',
			);
			const name = boxOf(text);
			const boxes = [...drawing.querySelectorAll('.box .outline')].map(boxOf);
			const toScreen = drawing.getScreenCTM();
			const points = [...drawing.querySelectorAll('.link')].flatMap((link) =>
				Array.from({ length: 300 }, (_, step) =>
					link.getPointAtLength((link.getTotalLength() * step) / 299).matrixTransform(toScreen),
				),
			);
			const covering = [...drawing.querySelectorAll('.words rect')]
				.map(boxOf)
				.filter(
					(words) =>
						words.left < name.right &&
						name.left < words.right &&
						words.top < name.bottom &&
						name.top < words.bottom,
				);

			text.scrollIntoView({ block: 'center', inline: 'center' });

			const { left, width, top, height } = boxOf(text);
			const over = Array.from({ length: 100 }, (_, step) =>
				document.elementFromPoint(left + (width * step) / 100, top + height / 2),
			).filter((element) => element.matches('.link'));

			return {
				covering: covering.length,
				over: over.length,
				behind: points.filter((point) => boxes.some((outline) => holds(outline, point))).length,
			};
		});

	for (const [what, ...arrows] of [
		['words on three arrows into it', 'Form>Import', 'Import>Store', 'Form>Store', 'Queue>Store', 'Import>Log'],
		['arrows that pass a layer', 'Form>Import', 'Import>Store', 'Form>Store', 'Import>Log', 'Form>Log'],
	]) {
		it(`keeps the name of a boundary free, and leads no arrow behind a box: ${what}`, async () => {
			const samples = { Form: ['mail: sam'], Import: Array(8).fill('mail: sam') };
			const edges = arrows.map((arrow) => {
				const [from, to] = arrow.split('>');

				return { from, to, label: 'Sends the mail address on' };
			});
			const nodes = [...new Set(edges.flatMap(({ from, to }) => [from, to]))].map((id) => ({
				id,
				label: id,
				shape: 'process',
				kind: 'context',
				sample: samples[id],
				group: ['Store', 'Log'].includes(id) ? 'net' : undefined,
			}));
			const side = { nodes, edges, groups: [{ id: 'net', label: 'Network of the company' }] };
			const walk = ARCHITECTURE.data.walk.map((step) => ({ ...step, from: 'Form', to: 'Import' }));
			const data = { ...ARCHITECTURE.data, before: side, after: side, records: [], walk };

			await page.setContent(renderArchitecture(PULL, { ...ARCHITECTURE, data }));

			assert.deepEqual(
				await page.locator('.focus:has([name=data]) .drawing').evaluateAll(countFaults),
				Array(2).fill({ covering: 0, over: 0, behind: 0 }),
			);
		});
	}

	it('works from the keyboard', async () => {
		await page.locator('#parts-none').focus();
		await page.keyboard.press('ArrowRight');
		assert.equal((await shown('parts')).length, 1);
	});
});

describe('what stands on the page', () => {
	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(renderArchitecture(PULL, ARCHITECTURE), (page) =>
			page.getByRole('button', { name: /^Next/ }).first().click(),
		));
});
