import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { pageProblems } from '../../lib/core/text/guard.mjs';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { assertClear } from '../../test-support/contrast.mjs';
import { AS_GIVEN, PRINTED, drawWithData, recordedOf } from '../../test-support/flow.mjs';
import { ARCHITECTURE } from '../../test-support/forms.mjs';
import { PULL, mainOf } from '../../test-support/pull-request.mjs';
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
	},
	after: {
		nodes: [
			{ id: 'a', label: 'Page', shape: 'screen', kind: 'context' },
			{ id: 'b', label: 'Worker', shape: 'process', kind: 'new' },
		],
		edges: [{ from: 'a', to: 'b' }],
	},
	result: { before: 'Runs on `main` thread', after: 'The page goes on.' },
	data: { skip: 'It stores nothing.' },
	walk: [
		{ title: 'Ask', from: 'a', to: 'b', before: 'Waits.', after: 'Goes on.' },
		{ title: 'Answer', from: 'b', to: 'a', before: 'Returns.', after: 'Returns.' },
	],
};

describe('renderArchitecture', () => {
	const html = renderArchitecture(PULL, DATA);

	it('can be published', () => assert.deepEqual(pageProblems(html), []));

	it('compares before with after, each with its own arrow heads', () => {
		assert.match(html, /shot--before">.*id="parts-before-tip".*shot--after">.*id="parts-after-tip"/);
		assert.match(html, /class="compare compare--apart"/);
		assert.doesNotMatch(mainOf(html), /Curtain|Onion|type="range"/);
		assert.match(html, /Runs on <code translate="no">main<\/code> thread/);
	});

	it('says what replaced a part, instead of calling it removed while it is still there', () => {
		assert.match(html, /class="mark"[^>]*>Replaced by Worker</);
		assert.match(html, /class="mark"[^>]*>Replaces Inline<\/text><text class="mark"[^>]*>search</);
		assert.match(html, /Removed or replaced by this PR/);
	});

	it('opens with what differs in each part and in the end, ahead of the diagram', () => {
		assert.match(
			html,
			/<h2>What is different<\/h2>[\s\S]*Inline search → Worker[\s\S]*What comes out in the end[\s\S]*<h2>How the parts connect<\/h2>/,
		);
	});

	it('says why it shows no data', () => {
		assert.match(
			html,
			/<h2>About the data<\/h2>[\s\S]*There is no diagram of the data\.<\/strong> It stores nothing\./,
		);
		assert.match(renderArchitecture(PULL, ARCHITECTURE), /No record was followed/);
		assert.ok(!drawWithData().includes('About the data'));
	});

	it('draws a changed part plain before the change, and with its colour and its mark after it', () => {
		const [, before, after] = renderArchitecture(PULL, ARCHITECTURE).split(/id="parts-(?:before|after)-tip"/);

		assert.match(before, /class="box box--context n0"/);
		assert.ok(!before.includes('Changed by this'));
		assert.match(before, /class="differs"[^>]*>Sends a name\./);
		assert.match(
			after,
			/class="box box--changed n0"[\s\S]*class="differs"[^>]*>Sends an address\.[\s\S]*Changed by this/,
		);
	});

	it('explains only the kinds in use', () => {
		assert.match(html, /key--removed/);
		assert.ok(!/<span class="key key--changed">/.test(html));
	});

	it('marks where the data starts and ends, only where the form names them', () => {
		const withEnds = { ...ARCHITECTURE, data: { ...ARCHITECTURE.data, ends: { start: 'a', end: 'b' } } };
		const page = drawWithData(withEnds);

		assert.deepEqual(pageProblems(page), []);
		assert.match(page, /class="end"[^>]*>▶ Start<[\s\S]*class="end"[^>]*>■ End</);
		assert.match(page, /\(document, the start, added by this PR\)/);
		assert.ok(!/▶ Start|■ End/.test(drawWithData()));
	});

	it('tells what happens to each record in one section, as a diagram and as text, above the fields', () => {
		const page = drawWithData();

		assert.deepEqual(pageProblems(page), []);
		assert.match(
			page,
			/<h2>How the data flows<\/h2>[\s\S]*Synthetic data<\/span> <span>These records were written for this page[\s\S]*value="diagram" autocomplete="off" checked[\s\S]*id="data-before-tip"[\s\S]*id="data-1-before-tip"[\s\S]*<div class="as-written">[\s\S]*<ol class="story">[\s\S]*<\/section>[\s\S]*<h2>What changes in the data<\/h2>[\s\S]*~ Renamed/,
		);
		assert.ok(!/Where the data goes|Every record at every stage/.test(page));
	});

	it('shows no data without a run, whatever the form says about it', () => {
		for (const page of [html, renderArchitecture(PULL, ARCHITECTURE)]) {
			assert.ok(!/How the data flows|class="story"|Synthetic data<\/span>/.test(page));
			assert.match(page, /Nothing was run for the boxes and arrows/);
		}
	});

	it('shows in a box only what happens to the record there, with a sign on each line that is taken out or put in', () => {
		const page = drawWithData();
		const [, before, after] = page.split(/id="data-(?:before|after)-tip"/);

		assert.match(
			before,
			/class="data data--passed"[^>]*>\u00a0\u00a0● Gets\u00a0through|Gets\u00a0through\u00a0as\u00a0it\u00a0is/,
		);
		assert.match(after, /class="data data--altered"[^>]*>[^<]*◆/);
		assert.match(after, /class="data data--removed"[^>]*>−[^<]*&quot;total&quot;:\u00a01</);
		assert.match(after, /class="data data--added"[^>]*>\+[^<]*&quot;total&quot;:\u00a0&quot;1&quot;</);
		assert.match(page, /−<\/strong> is taken out at that stage/);
	});

	it('explains the colours beside each diagram, and not in the head of the page', () => {
		const [head, ...rest] = drawWithData().split('<div class="row colours">');

		assert.equal(rest.length, 2);
		assert.ok(!head.includes('class="key'));
	});

	it('has every step of the data on the page, also one that no record takes', () => {
		const lost = { title: 'Nobody goes here', from: 'b', to: 'a', before: 'x', after: 'x' };
		const walk = [...ARCHITECTURE.data.walk, lost];
		const takes = (step) => step !== lost;
		const { scenes } = recordedOf(ARCHITECTURE.data, PRINTED);
		const page = drawWithData(
			{ ...ARCHITECTURE, data: { ...ARCHITECTURE.data, walk } },
			{ scenes: scenes.map((scene) => ({ ...scene, takes })) },
		);

		assert.equal(page.match(/Nobody goes here<\/label>/g).length, 1);
	});

	it('says how the data was followed, beside that nothing was run for the boxes and arrows', () => {
		const [, made] = drawWithData().split('How this was made, and how to repeat it');

		assert.match(
			made,
			/Nothing was run for the boxes and arrows[\s\S]*Scripts ran <code translate="no">node demo\/run\.mjs/,
		);
		assert.match(made, /The records that both commits were given, and what is read beside them\./);
	});
});

describe('the page in use', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		// Without motion, the page is at its place as soon as it scrolls.
		page = await browser.newPage({ reducedMotion: 'reduce' });
		await mountAsGitHub(page, drawWithData());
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

	it('walks through the steps of each record and back to the first, and leaves the other diagram alone', async () => {
		const [back, next] = await page.locator('.viewer:has([name=data]) .moves .move').all();
		const at = () =>
			page
				.locator('.viewer:has([name=data]) .at')
				.evaluate((place) => getComputedStyle(place, '::before').content.replaceAll('"', ''));
		const stops = [1, 2].flatMap((record) =>
			['', ', step 1 of 2', ', step 2 of 2'].map((step) => `Record ${record} of 2${step}`),
		);

		const ends = async () => [await back.getAttribute('aria-disabled'), await next.getAttribute('aria-disabled')];

		assert.deepEqual(await ends(), ['true', 'false']);

		for (const stop of stops.slice(1)) {
			await next.click();
			assert.equal(await at(), stop);
		}

		assert.deepEqual(await ends(), ['false', 'true']);
		assert.match((await shown('data')).join(), /Step 2 of 2/);

		for (const stop of stops.toReversed().slice(1)) {
			await back.click();
			assert.equal(await at(), stop);
		}

		assert.deepEqual(await ends(), ['true', 'false']);
		assert.ok(await page.locator('#data-none').isChecked());
		assert.deepEqual(await shown('data'), []);
		assert.deepEqual(await shown('parts'), []);
	});

	it('shows one record at a time, with what its boxes hold', async () => {
		const box = page.locator('.viewer:has([name=data]) .shot--after .n1:visible');

		assert.match(await box.textContent(), /◆.Altered/);
		await pick('data-none-1');
		assert.equal(await box.count(), 1);
		assert.match(await box.textContent(), /●.Gets.through.as.it.is/);
		await pick('data-none');
	});

	it('shows the same as text in place of a diagram, and all of both in print', async () => {
		const viewer = page.locator('.viewer:has([name=show-data])');
		const isShown = (selector) => viewer.locator(selector).first().isVisible();
		const choose = (name) => viewer.locator('.tools label', { hasText: name }).click();

		assert.deepEqual([await isShown('.focus'), await isShown('.story')], [true, false]);
		await choose('Text');
		assert.deepEqual([await isShown('.focus'), await isShown('.story')], [false, true]);
		assert.deepEqual(await viewer.locator('.tools :is(button, label):visible').allTextContents(), [
			'Diagram',
			'Text',
		]);
		assert.ok(await page.locator('.viewer:has([name=show-parts]) .focus').isVisible());
		await page.emulateMedia({ media: 'print' });
		assert.deepEqual([await isShown('.focus'), await isShown('.story')], [true, true]);
		assert.equal(await viewer.locator('.compare-view:visible').count(), 2);
		await page.emulateMedia({ media: 'screen' });
		await choose('Diagram');
		assert.deepEqual([await isShown('.focus'), await isShown('.story')], [true, false]);
	});

	it('goes from a part to its step in the data also while the data is shown as text', async () => {
		await page.locator('.viewer:has([name=show-data]) .tools label', { hasText: 'Text' }).click();
		await pick('parts-0');
		await page.getByRole('button', { name: 'See it in the data diagram' }).click();
		assert.ok(await page.locator('.viewer:has([name=show-data]) .focus').isVisible());
		assert.ok(await page.locator('#data-1').isChecked());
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
			() => page.locator('#parts-2').evaluate((radio) => radio.click()),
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
			() => page.locator('.focus:has([name=data]) .shot--after .n0:visible').click(),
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
			await page.locator('.focus:has([name=data]) .scene--0 .shot--after .link.e0').evaluate((arrow) => {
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
				marks: Array.from({ length: 6 }, (_, line) => ({ text: `${id}${line}: 1` })),
			})),
			edges: ids.slice(1).map((id, index) => ({ from: ids[index], to: id, label: 'data' })),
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
			await mountAsGitHub(page, drawWithData(TALL, AS_GIVEN));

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

		it(`keeps only the bar in view, which covers nothing that is picked, and shows its text, at ${width} by ${height}`, async () => {
			await page.setViewportSize({ width, height });
			await mountAsGitHub(page, drawWithData(TALL, AS_GIVEN));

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
			assert.ok(text.top >= bar && text.bottom < height / 2, `the text starts at ${text.top} of ${height}`);
			assert.ok(frame.bottom <= height, `the diagram ends at ${frame.bottom} of ${height}`);
			assert.equal(
				await viewer.locator('.at').evaluate((at) => getComputedStyle(at, '::before').content),
				'"1 of 8"',
			);
		});

		it(`keeps the diagram and its buttons in one place, whatever is picked, at ${width} by ${height}`, async () => {
			await page.setViewportSize({ width, height });
			await mountAsGitHub(page, drawWithData(TALL, AS_GIVEN));

			for (const view of ['parts', 'data']) {
				const { places, texts } = await page.locator(`.focus:has([name=${view}])`).evaluate((focus) => {
					const topOf = (element) => element.getBoundingClientRect().top + scrollY;
					const shown = (selector) =>
						[...focus.querySelectorAll(selector)].filter((item) => item.checkVisibility());
					const seen = { places: new Set(), texts: new Set() };

					focus.querySelector('.lists details').open = true;

					for (const label of shown('.lists label')) {
						label.querySelector('input').click();
						seen.places.add(['.compare', '.lists label'].flatMap(shown).map(topOf).join());
						seen.texts.add(shown('.about')[0].getBoundingClientRect().height);
					}

					return { places: seen.places.size, texts: seen.texts.size };
				});

				assert.ok(texts > 1, `${view}: every text is as long as the others, so nothing could move`);
				assert.equal(places, 1, `${view}: something moved`);
			}
		});

		it(`has the text right above the diagram, or beside it and as tall, at ${width} by ${height}`, async () => {
			await page.setViewportSize({ width, height });
			await mountAsGitHub(page, drawWithData(TALL, AS_GIVEN));

			const [frame, text] = await page
				.locator('.focus')
				.first()
				.evaluate((focus) =>
					['.compare', '.abouts'].map((selector) => {
						const { left, right, top, bottom } = focus.querySelector(selector).getBoundingClientRect();

						return { left, right, top, bottom };
					}),
				);

			if (width > 1400) {
				assert.ok(text.left > frame.right);
				assert.deepEqual([text.top, text.bottom], [frame.top, frame.bottom]);
			} else {
				assert.equal(frame.top - text.bottom, 14);
			}
		});

		it(`keeps the bar in view at the end of each diagram, and changes that one alone, at ${width} by ${height}`, async () => {
			await page.setViewportSize({ width, height });
			await mountAsGitHub(page, drawWithData(TALL, AS_GIVEN));

			const [parts, data] = await page.locator('.viewer').all();

			await data.locator('.compare').evaluate((element) => element.scrollIntoView({ block: 'end' }));
			assert.ok(
				await data.locator('.move--next').evaluate((element) => {
					const { left, width: wide, top, height: high } = element.getBoundingClientRect();

					return element.contains(document.elementFromPoint(left + wide / 2, top + high / 2));
				}),
				'Next is covered or out of view',
			);
			await data.locator('.tools label', { hasText: 'Text' }).click();
			assert.deepEqual(
				[await parts.locator('.focus').isVisible(), await data.locator('.focus').isVisible()],
				[true, false],
			);
		});
	}

	it('leaves room in the window for the text above a diagram, and more for the diagram where the text is beside it', async () => {
		await page.setViewportSize({ width: 1000, height: 900 });
		await mountAsGitHub(page, drawWithData(TALL, AS_GIVEN));

		const seen = new Set();

		for (let width = 700; width <= 1900; width += 50) {
			await page.setViewportSize({ width, height: 900 });

			const frames = await page.locator('.focus').evaluateAll((all) =>
				all.map((focus) => {
					const [frame, lists, text] = ['.compare-view', '.lists', '.abouts'].map((selector) =>
						[...focus.querySelectorAll(selector)]
							.find((item) => item.checkVisibility())
							.getBoundingClientRect(),
					);

					return {
						isBeside: text.left > frame.right,
						isBelow: lists.top >= frame.bottom,
						height: frame.height,
					};
				}),
			);

			for (const { isBeside, isBelow, height } of frames) {
				assert.ok(isBelow, `the buttons at ${width}`);
				assert.equal(height, isBeside ? 750 : 624, `the diagram at ${width}`);
				seen.add(isBeside);
			}
		}

		assert.equal(seen.size, 2, 'the text is on one side only at every width');
	});

	it('opens a diagram where all of it is in view at 80% or more, and says that there is more where it is not', async () => {
		const cut = ({ nodes, edges }) => ({ nodes: nodes.slice(0, 3), edges: edges.slice(0, 2) });
		const shorter = {
			...ARCHITECTURE,
			before: cut(TALL.before),
			after: cut(TALL.after),
			walk: TALL.walk.slice(0, 2).map(({ dataStep: _dataStep, ...step }) => step),
		};

		await page.setViewportSize({ width: 1440, height: 900 });
		await mountAsGitHub(page, drawWithData(shorter));

		const focus = page.locator('.focus:has([name=parts])');
		const full = await focus
			.locator('.drawing')
			.first()
			.evaluate((drawing) => drawing.viewBox.baseVal.height);
		const seen = new Set();

		for (let height = 320; height <= 900; height += 10) {
			await page.setViewportSize({ width: 1440, height });

			const { size, isAll, isTold } = await focus.evaluate((element) => {
				const frame = element.querySelector('.compare-view');
				const drawing = element.querySelector('.drawing');

				return {
					size: drawing.getBoundingClientRect().height,
					isAll: frame.scrollHeight <= frame.clientHeight + 1,
					isTold: element.querySelector('.more').checkVisibility(),
				};
			});
			const share = Math.round((100 * size) / full);

			assert.ok(share >= 80, `${share}% at ${height}`);
			assert.equal(isTold, !isAll, `at ${height}, with ${share}%`);
			seen.add(isAll ? share : 'more');
		}

		assert.ok(seen.has(100) && seen.has(80) && seen.has('more'), [...seen].join());
	});

	/** An architecture whose parts take much room beside each other. */
	const spreadOver = (ids) => {
		const wide = ids.map((id) => ({ id, label: id, shape: 'module', kind: 'context' }));
		const spread = (side) => ({
			...side,
			nodes: [...side.nodes, ...wide],
			edges: [...side.edges, ...wide.map(({ id }) => ({ from: id, to: 'b' })), { from: 'b', to: 'a' }],
		});

		return { ...ARCHITECTURE, before: spread(ARCHITECTURE.before), after: spread(ARCHITECTURE.after) };
	};
	const WIDE = spreadOver(['c', 'd', 'e', 'f', 'g', 'h']);

	it('makes both sides smaller before it puts one above the other', async () => {
		await page.setViewportSize({ width: 1000, height: 1200 });
		await mountAsGitHub(page, drawWithData(spreadOver(['c', 'd'])));

		const focus = page.locator('.focus:has([name=parts])');
		const seen = new Set();

		for (let width = 700; width <= 1900; width += 25) {
			await page.setViewportSize({ width, height: 1200 });

			const { isStacked, share, isWide } = await focus.evaluate((element) => {
				const [before, after] = [...element.querySelectorAll('.drawing')].map((drawing) =>
					drawing.getBoundingClientRect(),
				);
				const frame = element.querySelector('.compare-view');
				const full = element.querySelector('.drawing').viewBox.baseVal.width;

				return {
					isStacked: after.top > before.top,
					share: Math.round((100 * before.width) / full),
					isWide: frame.scrollWidth > frame.clientWidth + 1,
				};
			});

			assert.ok(isStacked ? share === 100 : share >= 75 && !isWide, `${share}% at ${width}`);
			seen.add(isStacked ? 'stacked' : share);
		}

		assert.ok(seen.has('stacked') && seen.size > 2, [...seen].join());
	});

	it('puts before and after side by side wherever a diagram has the room, whatever the other one needs', async () => {
		const tops = (view) =>
			Promise.all(
				['before', 'after'].map(async (side) => {
					const shot = page.locator(`.focus:has([name=${view}]) .shot--${side}:visible`);

					return (await shot.boundingBox()).y;
				}),
			);

		await page.setViewportSize({ width: 1280, height: 720 });
		await mountAsGitHub(page, drawWithData(WIDE));

		const [parts, data] = [await tops('parts'), await tops('data')];

		assert.notEqual(parts[0], parts[1]);
		assert.equal(data[0], data[1]);
	});

	it('covers no button of the bar on a phone, and keeps one row of it in view', async () => {
		await page.setViewportSize({ width: 390, height: 700 });
		await mountAsGitHub(page, drawWithData(WIDE));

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
		await mountAsGitHub(page, drawWithData(WIDE));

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
			const lengths = { Form: 1, Import: 8 };
			const edges = arrows.map((arrow) => {
				const [from, to] = arrow.split('>');

				return { from, to, label: 'Sends the mail address on' };
			});
			const nodes = [...new Set(edges.flatMap(({ from, to }) => [from, to]))].map((id) => ({
				id,
				label: id,
				shape: 'process',
				kind: 'context',
				marks: Array(lengths[id] ?? 0).fill({ text: 'mail: sam' }),
				group: ['Store', 'Log'].includes(id) ? 'net' : undefined,
			}));
			const side = { nodes, edges, groups: [{ id: 'net', label: 'Network of the company' }] };
			const walk = ARCHITECTURE.data.walk.map((step) => ({ ...step, from: 'Form', to: 'Import' }));
			const data = { ...ARCHITECTURE.data, before: side, after: side, records: [], walk };

			await mountAsGitHub(page, drawWithData({ ...ARCHITECTURE, data }, AS_GIVEN));

			assert.deepEqual(
				await page.locator('.focus:has([name=data]) .drawing').evaluateAll(countFaults),
				Array(2).fill({ covering: 0, over: 0, behind: 0 }),
			);
		});
	}

	it('works from the keyboard', async () => {
		await page.locator('.viewer:has([name=parts]) .tools').evaluate((bar) => bar.scrollIntoView());
		await page.locator('#parts-none').focus();
		await page.keyboard.press('ArrowRight');
		assert.match((await shown('parts')).join(), /^Step 1 of /);
	});
});

describe('what stands on the page', () => {
	it('keeps the colours of its keys where the system sets the colours', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage({ forcedColors: 'active' });

			await mountAsGitHub(page, renderArchitecture(PULL, DATA));

			const [added, removed] = await Promise.all(
				['.key--new', '.key--removed'].map((selector) =>
					page
						.locator(selector)
						.first()
						.evaluate((key) => getComputedStyle(key).borderLeftColor),
				),
			);

			assert.notEqual(added, removed);
		} finally {
			await browser.close();
		}
	});

	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(drawWithData(), (page) => page.getByRole('button', { name: /^Next/ }).first().click()));

	describe('with everything that can happen to a record', () => {
		const NAMES = ['a1', 'a2', 'a3', 'a4'];
		const long = 'a long value '.repeat(9).trim();
		const records = NAMES.map((id) => ({ id, note: long }));
		const recorded = {
			...ARCHITECTURE.data.recorded,
			inputs: records.map((record) => ({
				name: record.id,
				path: `demo/${record.id}.json`,
				text: JSON.stringify(record, null, 2),
				why: 'The menu reads it.[^menu]',
				lacks: ['total'],
			})),
		};
		const [passed, altered] = records;
		const checked = drawWithData(
			ARCHITECTURE,
			recordedOf(
				{ ...ARCHITECTURE.data, recorded },
				{
					head: {
						b: {
							out: [passed, { ...altered, note: 'short', added: true }, { id: 'n1', note: long }],
							refused: { a3: `the total is missing, ${long}` },
						},
					},
				},
			),
		);

		it('can be seen by everyone as well', () => assertClear(checked));

		it('fits on a phone, and sets both sides beside each other on a wide screen', async () => {
			const browser = await openTestBrowser();

			try {
				for (const [width, isBeside] of [
					[390, false],
					[1280, true],
				]) {
					const page = await browser.newPage({ viewport: { width, height: 800 } });

					await mountAsGitHub(page, checked);
					await page.locator('.viewer:has([name=show-data]) .tools label', { hasText: 'Text' }).click();

					const [before, after] = await page
						.locator('.leg')
						.first()
						.locator('~ .leg >.side')
						.evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().top));

					assert.equal(before === after, isBeside, `${width}px`);
					assert.ok(
						await page
							.locator('.story')
							.evaluateAll((all) => all.every((story) => story.scrollWidth <= story.clientWidth)),
						`${width}px is too narrow`,
					);
					assert.equal(await page.locator('.story li:has(details[open]) .datum').first().isVisible(), true);
				}
			} finally {
				await browser.close();
			}
		});
	});
});
