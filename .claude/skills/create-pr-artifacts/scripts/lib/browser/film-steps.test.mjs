import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { escapeHtml } from '../../render/text/html.mjs';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { DRAG, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { openPage } from './browser.mjs';
import { followVisibly } from './film-steps.mjs';
import { nameThings } from './scene-setup.mjs';

const PAGE = `<!doctype html><style>body{margin:0;height:4000px}*{position:absolute;margin:0}</style>
	<button style="left:300px;top:100px;width:100px;height:40px">Go</button>
	<input id="name" style="top:200px"><input id="day" type="date" style="top:240px">
	<input id="slide" type="range" value="50" style="left:0;top:300px;width:400px">
	<a style="top:3000px">Far</a>
	<script>
		window.seen = { moves: 0, typed: 0, slid: 0, scrolled: 0 };
		addEventListener('mousemove', () => (seen.moves += 1));
		addEventListener('scroll', () => (seen.scrolled += 1));
		document.querySelector('#name').addEventListener('input', () => (seen.typed += 1));
		document.querySelector('#slide').addEventListener('input', () => (seen.slid += 1));
		document.querySelector('button').addEventListener('click', () => (seen.clicked = true));
	</script>`;

describe('followVisibly', () => {
	let browser;
	let page;
	let close;

	before(async () => {
		browser = await openTestBrowser();
		({ page, close } = await openPage(browser, { viewport: { width: 800, height: 600 }, motion: true }));
	});

	after(async () => {
		await close?.();
		await browser?.close();
	});

	it('moves, types, drags and scrolls in many small parts, and notes where', async () => {
		await page.setContent(PAGE);

		const { results, log } = await followVisibly(page, [
			{ action: 'click', selector: 'button' },
			{ action: 'fill', selector: '#name', value: 'Ada L' },
			{ action: 'fill', selector: '#day', value: '2026-12-22' },
			{ action: 'drag', selector: '#slide', value: '90%' },
			{ action: 'press', value: 'Tab' },
			{ action: 'scrollTo', selector: 'a' },
		]);
		const seen = await page.evaluate(() => ({
			...window.seen,
			name: document.querySelector('#name').value,
			day: document.querySelector('#day').value,
			slide: document.querySelector('#slide').valueAsNumber,
		}));

		assert.ok(results.every(({ status }) => status === 'passed'));
		assert.deepEqual([seen.clicked, seen.name, seen.day], [true, 'Ada L', '2026-12-22']);
		assert.ok(seen.typed >= 5, `${seen.typed} letters`);
		assert.ok(seen.moves > 30, `${seen.moves} moves`);
		assert.ok(seen.slid > 8 && seen.slide > 80, `${seen.slid} changes to ${seen.slide}`);
		assert.ok(seen.scrolled > 5, `${seen.scrolled} scroll events`);

		const pressed = log.pointer.find(({ down }) => down);

		assert.deepEqual([Math.round(pressed.x), Math.round(pressed.y)], [350, 120]);
		assert.equal(log.steps.length, 6);
		assert.deepEqual(log.steps[0].box, { x: 300, y: 100, width: 100, height: 40 });
		assert.deepEqual(
			log.keys.map(({ label }) => label),
			['Tab'],
		);
	});

	it('drags and holds with a finger on a phone, between the places where things are then', async () => {
		const phone = await openPage(browser, { viewport: { width: 390, height: 844 }, mobile: true, motion: true });

		try {
			await phone.page.setContent(mapPage({ camera: 20, builds: true }));

			const { results, log } = await followVisibly(
				phone.page,
				nameThings([DRAG, { action: 'hold', selector: 'the home', value: '300' }], THINGS),
			);
			const seen = await phone.page.evaluate(() => ({ events: [...new Set(game.seen)], road: game.hasRoad() }));

			assert.deepEqual(
				results.map(({ status }) => status),
				['passed', 'passed'],
			);
			assert.ok(
				seen.road && seen.events.slice(0, 3).join() === 'touchstart,touchmove,touchend',
				seen.events.join(),
			);
			assert.equal(log.isFinger, true);

			const pressed = log.pointer.filter(({ down }) => down);

			assert.deepEqual([pressed[0].x, pressed[0].y], [110, 120]);
			// The camera keeps both ends of the drag in view.
			assert.deepEqual(log.steps[0].box, { x: 40, y: 50, width: 300, height: 440 });
			assert.ok(pressed.at(-1).at - log.steps[1].at >= 0);
		} finally {
			await phone.close();
		}
	});

	it('keeps what is above and below a control in view when it scrolls to it', async () => {
		await page.goto('about:blank');
		await page.setContent(
			'<body style="margin:0;height:4000px"><main style="width:500px;margin-left:50px"><img style="display:block;height:400px;margin-top:500px"><button>Next</button></main>',
		);

		const { results, log } = await followVisibly(page, [{ action: 'click', selector: 'button' }]);
		const { top, margin } = await page.evaluate(() => ({
			top: document.querySelector('img').getBoundingClientRect().top,
			margin: document.querySelector('button').style.scrollMargin,
		}));

		assert.equal(results[0].status, 'passed');
		assert.ok(top >= 0, `the picture starts at ${top}`);
		assert.ok(log.steps[0].box.y + log.steps[0].box.height <= 450);
		assert.deepEqual(log.steps[0].column, { x: 50, width: 500 });
		assert.equal(margin, '');
	});

	it('notes what a key moves to, for the camera to look at', async () => {
		await page.setContent(
			'<button style="position:absolute;left:600px;top:20px;width:80px;height:30px">Menu</button>',
		);

		const { log } = await followVisibly(page, [{ action: 'press', value: 'Tab' }]);

		assert.deepEqual(log.steps[0].box, { x: 600, y: 20, width: 80, height: 30 });
	});

	it('clicks in other ways and types where the cursor is, inside a frame of a frame', async () => {
		const editor = `<body style="margin:0"><div id="editor" contenteditable style="position:absolute;left:20px;top:30px;width:200px;height:40px">word</div>`;
		const inner = `<body style="margin:0"><iframe style="position:absolute;border:0;left:10px;top:10px;width:500px;height:300px" srcdoc="${escapeHtml(editor)}"></iframe>`;

		await page.setContent(
			`<body style="margin:0"><iframe class="panel" style="position:absolute;border:0;left:100px;top:100px;width:600px;height:400px" srcdoc="${escapeHtml(inner)}"></iframe><p oncontextmenu="this.textContent = 'menu'">Row</p>`,
		);

		const selector = 'iframe.panel >> frame >> iframe >> frame >> #editor';
		const { results, log } = await followVisibly(page, [
			{ action: 'rightClick', selector: 'p' },
			{ action: 'doubleClick', selector },
			{ action: 'type', value: 'hello' },
		]);

		assert.deepEqual(
			results.map(({ status }) => status),
			['passed', 'passed', 'passed'],
		);
		assert.equal(await page.locator('p').innerText(), 'menu');
		assert.equal(await page.frameLocator('.panel').frameLocator('iframe').locator('#editor').innerText(), 'hello');
		assert.deepEqual(log.steps[1].box, { x: 130, y: 140, width: 200, height: 40 });
	});

	it('scrolls to what is in a frame outside the window, and only as far as it has to', async () => {
		const frameOf = (html, style) =>
			`<iframe style="position:absolute;border:5px solid;left:50px;${style}" srcdoc="${escapeHtml(html)}"></iframe>`;
		const button =
			'<body style="margin:0;height:2000px"><button style="position:absolute;left:0;top:900px;width:80px;height:40px" onclick="this.textContent = 1">Go</button>';
		const inner = `<body style="margin:0;height:1500px">${frameOf(button, 'top:700px;width:300px;height:300px')}`;

		await page.goto('about:blank');
		await page.setContent(
			`<body style="margin:0;height:4000px">${frameOf(inner, 'top:1000px;width:500px;height:900px')}`,
		);

		const selector = 'iframe >> frame >> iframe >> frame >> button';
		const { results, log } = await followVisibly(page, [
			{ action: 'click', selector },
			{ action: 'click', selector },
			{ action: 'scrollTo', selector },
		]);
		const [first, second] = log.steps.map(({ box }) => box);

		assert.ok(results.every(({ status }) => status === 'passed'));
		assert.ok(first.y >= 0 && first.y + first.height <= 600, `the button is at ${first.y}`);
		assert.deepEqual(second, first);

		const pressed = log.pointer.find(({ down }) => down);

		assert.deepEqual(
			[Math.round(pressed.x), Math.round(pressed.y)],
			[Math.round(first.x + 40), Math.round(first.y + 20)],
		);

		const { y } = await page.frameLocator('iframe').frameLocator('iframe').locator('button').boundingBox();

		assert.ok(Math.abs(y + 20 - 300) < 5, `the button ends at ${y}`);
	});

	it('scrolls to a frame below the window although its control is in view inside it', async () => {
		await page.goto('about:blank');
		await page.setContent(
			'<body style="margin:0;height:4000px"><iframe style="position:absolute;border:0;left:0;top:1500px;width:400px;height:300px" srcdoc="<button>Go</button>"></iframe>',
		);

		const { results, log } = await followVisibly(page, [
			{ action: 'click', selector: 'iframe >> frame >> button' },
		]);
		const [{ box }] = log.steps;

		assert.equal(results[0].status, 'passed');
		assert.ok(box.y >= 0 && box.y + box.height <= 600, `the button is at ${box.y}`);
	});

	it('scrolls to what a list has scrolled away, and out from behind a header', async () => {
		await page.goto('about:blank');
		await page.setContent(`<style>body{margin:0;height:3000px}</style>
			<header style="position:sticky;top:0;height:100px;background:#fff;z-index:1"></header>
			<ul style="margin:0;padding:0;height:120px;overflow:auto">${Array.from({ length: 20 }, (_, index) => `<li style="height:40px" id="item-${index}">${index}</li>`).join('')}</ul>
			<button id="behind" style="position:absolute;top:400px;height:40px">Go</button>
			<script>
				addEventListener('mousedown', ({ target }) => (window.pressed = target.id));
			</script>`);

		const pressedBy = async (selector) => {
			const { results } = await followVisibly(page, [{ action: 'hold', selector, value: '10' }]);

			return [results[0].status, await page.evaluate(() => window.pressed)];
		};

		assert.deepEqual(await pressedBy('#item-15'), ['passed', 'item-15']);
		await page.evaluate(() => scrollTo(0, 370));
		assert.deepEqual(await pressedBy('#behind'), ['passed', 'behind']);
	});

	it('types a text of several lines without pressing Enter', async () => {
		await page.setContent(
			"<textarea onkeydown=\"if (event.key === 'Enter') { event.preventDefault(); this.value = ''; }\"></textarea>",
		);
		await followVisibly(page, [{ action: 'fill', selector: 'textarea', value: 'one\ntwo' }]);
		assert.equal(await page.inputValue('textarea'), 'one\ntwo');
	});

	it('says which step the page could not do', async () => {
		await page.setContent('<p>x</p>');
		page.setDefaultTimeout(200);

		const { results } = await followVisibly(page, [{ action: 'click', selector: '#gone' }]);

		assert.equal(results[0].status, 'failed');
		assert.equal(results[0].title, 'click #gone');
	});
});
