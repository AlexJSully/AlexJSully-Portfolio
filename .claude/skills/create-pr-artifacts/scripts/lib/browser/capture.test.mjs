import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import {
	captureState,
	describeRegions,
	describeStep,
	describeStored,
	dragPath,
	followSteps,
	visit,
} from './capture.mjs';

const PAGE = `<!doctype html><title>t</title><style>body{margin:0}button{position:absolute;left:0;top:0;width:200px;height:100px}</style>
	<button aria-label="Show contact" onclick="document.querySelector('p').textContent='Write to jo@company.io'">Show</button><p style="margin-top:120px"></p>
	<input id="name" style="position:absolute;top:200px">
	<button id="slow" style="top:300px" onclick="document.querySelector('#far').scrollIntoView({ behavior: 'smooth' })">Scroll</button>
	<section id="card" style="position:absolute;top:400px;width:300px;height:300px"><h2 style="margin:0">Results</h2><p>Zero</p></section>
	<output style="position:absolute;top:720px"></output><script>document.querySelector('output').textContent = localStorage.getItem('seen')</script>
	<div id="far" style="position:absolute;top:9000px;width:9px;height:2000px"></div>`;

/** Pages that answer otherwise, by address. The late one loads another page as soon as it is watched for scrolling. */
const ANSWERS = {
	'/late': [
		200,
		`<script>const add = document.addEventListener;
			document.addEventListener = function (type, ...rest) { if (type === 'scroll') location.href = '/'; add.call(this, type, ...rest); };</script>`,
	],
	'/restless': [
		200,
		`<script>const add = document.addEventListener;
			document.addEventListener = function (type, ...rest) { if (type === 'scroll') location.reload(); add.call(this, type, ...rest); };</script>`,
	],
	'/late-answer': [
		200,
		`<button onclick="setTimeout(async () => { document.querySelector('p').textContent = await (await fetch('/slow')).text(); }, 200)">Load</button><p>Loading</p>`,
	],
	'/broken': [500, 'Something went wrong'],
};

describe('dragPath', () => {
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage();
		await page.setContent(
			'<style>body{margin:0}*{position:absolute;margin:0}</style><input type="range" min="10" max="20" value="12" style="left:0;top:0;width:200px;height:20px"><div style="left:100px;top:100px;width:400px;height:200px"></div><p style="left:600px;top:100px;width:100px;height:100px"></p>',
		);
	});

	after(() => browser?.close());

	for (const [what, selector, value, path] of [
		[
			'over the points of an element',
			'div',
			'25% > 75%, 10%',
			[
				[200, 200],
				[400, 120],
			],
		],
		[
			'over points between two whole percents',
			'div',
			'12.5%,50% > 87.5%,50%',
			[
				[150, 200],
				[450, 200],
			],
		],
		[
			'from the thumb of a slider',
			'input',
			'90%',
			[
				[40, 10],
				[180, 10],
			],
		],
		[
			'onto another element',
			'div',
			'p',
			[
				[300, 200],
				[650, 150],
			],
		],
	]) {
		it(`goes ${what}`, async () => {
			const points = await dragPath(page, { action: 'drag', selector, value });

			assert.deepEqual(
				points.map(({ x, y }) => [Math.round(x), Math.round(y)]),
				path,
			);
		});
	}
});

describe('followSteps', () => {
	it('says whether an element is missing or hidden when a step cannot use it', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();

			await page.setContent('<button hidden>Go</button><button>Go</button><p hidden>x</p>');
			page.setDefaultTimeout(150);

			const reasonFor = async (selector) => (await followSteps(page, [{ action: 'click', selector }]))[0].actual;

			assert.match(await reasonFor('#gone'), /No element of the page matches it/);
			assert.match(
				await reasonFor('button'),
				/The first of 2 elements that match it is hidden\. Add ` >> visible=true`/,
			);
			assert.match(await reasonFor('p'), /The element that matches it is hidden/);

			await page.setContent(
				'<button disabled>Off</button><a href="#x">Go</a><div id="cover" style="position:fixed;inset:60px 0 0"></div><a href="#x" style="position:absolute;top:90px">Under</a><style>div{z-index:1}</style>',
			);
			assert.match(await reasonFor('button'), /The element is disabled\./);
			assert.match(await reasonFor('text=Under'), /Something else covers the element: <div id="cover"/);
		} finally {
			await browser.close();
		}
	});

	it('fails when a press or the start of a drag would miss the element', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage({ viewport: { width: 400, height: 300 } });

			await page.setContent(`<style>body{margin:0}body>*{position:absolute}</style>
				<div id="free" style="top:0;width:100px;height:40px"><span>Free</span></div>
				<div id="under" style="top:60px;width:100px;height:40px"></div><div id="over" style="top:50px;width:120px;height:60px"></div>
				<div id="off" style="position:fixed;left:900px;top:0;width:100px;height:40px"></div>
				<label style="top:150px"><input type="checkbox" style="opacity:0"><i style="position:absolute;inset:0">Box</i></label>`);

			const outcomeOf = async (step) => (await followSteps(page, [step]))[0];
			const hold = (selector) => outcomeOf({ action: 'hold', selector, value: '10' });
			const drag = (selector, value) => outcomeOf({ action: 'drag', selector, value });

			assert.equal((await hold('#free')).status, 'passed');
			assert.equal((await hold('input')).status, 'passed');
			assert.match((await hold('#under')).actual, /something else covers it: div#over/);
			assert.match((await hold('#off')).actual, /it is at 950, 20, outside the window of 400 by 300/);
			assert.equal((await drag('#free', '20% > 80%')).status, 'passed');
			assert.match((await drag('#under', '20% > 80%')).actual, /something else covers it: div#over/);
			assert.match((await drag('#free', '#off')).actual, /it is at 950, 20, outside the window/);
		} finally {
			await browser.close();
		}
	});

	it('drags a slider that is at its end', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();

			await page.setContent('<input type="range" value="100" style="width:200px">');

			const [{ status }] = await followSteps(page, [{ action: 'drag', selector: 'input', value: '50%' }]);
			const value = await page.locator('input').evaluate((element) => element.valueAsNumber);

			assert.equal(status, 'passed');
			assert.ok(value > 40 && value < 60, `it is at ${value}`);
		} finally {
			await browser.close();
		}
	});
});

describe('describeStep', () => {
	it('names the action, the element and the value', () => {
		assert.equal(describeStep({ action: 'fill', selector: '#name', value: 'Ada' }), 'fill #name "Ada"');
		assert.equal(describeStep({ action: 'click', selector: 'button' }), 'click button');
		assert.equal(
			describeStep({ action: 'store', value: 'save={"a":1}' }),
			'store a value for "save" and load the page again',
		);
	});
});

describe('describeStored', () => {
	it('names the keys of synthetic data, and says nothing without any', () => {
		assert.match(
			describeStored([
				{ action: 'store', value: 'save={"a":"b=c"}' },
				{ action: 'click', selector: 'a' },
			]),
			/synthetic saved data \(`save`\)/,
		);
		assert.equal(describeStored([{ action: 'click', selector: 'a' }]), '');
	});
});

describe('captureState', () => {
	let browser;
	let site;
	let origin;

	before(async () => {
		browser = await openTestBrowser();
		site = await serve((request, response) => {
			const [status, body] = ANSWERS[request.url] ?? [200, PAGE];

			if (request.url === '/slow') {
				setTimeout(() => response.end('Loaded'), 1000);

				return;
			}

			response.writeHead(status, { 'content-type': 'text/html' }).end(body);
		});
		origin = site.url;
	});

	after(() => Promise.all([browser?.close(), site?.stop()]));

	it('loads a page again when only the part of its address after the hash differs', async () => {
		const page = await browser.newPage();

		try {
			assert.equal(await visit(page, `${origin}/#/a`), 200);
			await page.evaluate(() => (globalThis.wasHere = true));
			assert.equal(await visit(page, `${origin}/#/b`), 200);
			assert.deepEqual(await page.evaluate(() => [location.hash, globalThis.wasHere]), ['#/b', undefined]);
		} finally {
			await page.close();
		}
	});

	it('waits for the page that another one goes on to, and gives up on one that never stays', async () => {
		const {
			status,
			describe: name,
			close,
		} = await captureState(browser, origin, { path: '/late', steps: [] }, 'desktop');

		assert.equal(status, 200);
		assert.deepEqual(await name([{ x: 0, y: 0, width: 100, height: 90 }]), ['button "Show contact"']);
		await close();
		await assert.rejects(
			captureState(browser, origin, { path: '/restless', steps: [] }, 'desktop'),
			/^CliError: `\/restless` did not load: it kept loading another page/,
		);
	});

	it('names the labelled part of the page that a region is in, unless that part is much larger', async () => {
		const page = await browser.newPage();

		try {
			await page.setContent(`<style>body{margin:0}</style>
				<section aria-label="Your privacy choices" style="width:300px;height:200px"><div style="height:200px"><div style="height:200px">We use cookies</div></div></section>
				<main aria-label="Everything" style="height:3000px"><div style="width:300px;height:100px">Text</div></main>`);
			assert.deepEqual(
				await describeRegions(page, [
					{ x: 0, y: 0, width: 300, height: 180 },
					{ x: 0, y: 200, width: 300, height: 100 },
				]),
				['section "Your privacy choices"', 'div'],
			);
		} finally {
			await page.close();
		}
	});

	it('returns the status that the page answered with', async () => {
		const { status, close } = await captureState(browser, origin, { path: '/broken', steps: [] }, 'desktop');

		assert.equal(status, 500);
		await close();
	});

	it('follows the steps, covers email addresses, and names the element at a point', async () => {
		const steps = [
			{ action: 'click', selector: 'button' },
			{ action: 'fill', selector: '#name', value: 'Ada' },
			{ action: 'press', value: 'Tab' },
		];
		const capture = await captureState(browser, origin, { path: '/', steps }, 'desktop');

		assert.deepEqual(
			capture.steps.map(({ status }) => status),
			['passed', 'passed', 'passed'],
		);
		assert.equal(capture.emails, 1);
		assert.equal(capture.png.readUInt32BE(16), 1280);
		assert.deepEqual(await capture.describe([{ x: 0, y: 0, width: 100, height: 90 }]), ['button "Show contact"']);
		await capture.close();
	});

	it('names a whole card by its heading, and not by words elsewhere in it', async () => {
		const { describe: name, close } = await captureState(browser, origin, { path: '/', steps: [] }, 'desktop');

		try {
			assert.deepEqual(
				await name([
					{ x: 0, y: 400, width: 300, height: 300 },
					{ x: 200, y: 600, width: 16, height: 16 },
				]),
				['section#card "Results"', 'section#card'],
			);
		} finally {
			await close();
		}
	});

	it('takes a step only at the size it is for', async () => {
		const steps = [{ action: 'click', selector: 'button', on: 'mobile' }];
		const [desktop, mobile] = await Promise.all(
			['desktop', 'mobile'].map((size) => captureState(browser, origin, { path: '/', steps }, size)),
		);

		assert.deepEqual([desktop.steps.length, mobile.steps.length], [0, 1]);
		await Promise.all([desktop.close(), mobile.close()]);
	});

	it('starts the page with a stored value, which is no step of its use', async () => {
		const steps = [
			{ action: 'store', value: 'seen=a=b' },
			{ action: 'waitFor', selector: 'text="a=b"' },
		];
		const capture = await captureState(browser, origin, { path: '/', steps }, 'desktop');

		assert.deepEqual(
			capture.steps.map(({ status }) => status),
			['passed'],
		);
		await capture.close();
	});

	it('puts the scene in place after a step has stored its value', async () => {
		const capture = await captureState(
			browser,
			origin,
			{
				path: '/',
				steps: [{ action: 'store', value: 'seen=yes' }],
				setup: { about: 'x', set: "document.querySelector('output').append(' set')" },
			},
			'desktop',
		);

		try {
			assert.equal(await capture.page.locator('output').textContent(), 'yes set');
		} finally {
			await capture.close();
		}
	});

	it('waits for a smooth scroll to end', async () => {
		const steps = [{ action: 'click', selector: '#slow' }];
		const { describe: name, close } = await captureState(browser, origin, { path: '/', steps }, 'desktop');

		try {
			assert.deepEqual(await name([{ x: 0, y: 0, width: 8, height: 8 }]), ['div#far']);
		} finally {
			await close();
		}
	});

	it('waits for the answer to what a step asks for', async () => {
		const steps = [{ action: 'click', selector: 'button' }];
		const { page, close } = await captureState(browser, origin, { path: '/late-answer', steps }, 'desktop');

		try {
			assert.equal(await page.locator('p').textContent(), 'Loaded');
		} finally {
			await close();
		}
	});

	it('says that a page did not load', async () => {
		await assert.rejects(
			captureState(browser, 'http://localhost:1', { path: '/x', steps: [] }, 'desktop'),
			/^CliError: `\/x` did not load: /,
		);
	});

	it('reports the step that failed and skips the rest', async () => {
		const steps = [
			{ action: 'select', selector: '#name', value: 'x' },
			{ action: 'click', selector: 'button' },
		];
		const capture = await captureState(browser, origin, { path: '/', steps }, 'mobile');

		assert.deepEqual(
			capture.steps.map(({ status }) => status),
			['failed', 'skipped'],
		);
		assert.match(capture.steps[0].actual, /select/i);
		await capture.close();
	});
});
