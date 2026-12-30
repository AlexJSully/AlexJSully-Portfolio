import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { countPages, openTestBrowser, serve } from '../../test-support/browser.mjs';
import { DRAG, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { serveFolder } from '../project/workspace.mjs';
import { openPage } from './browser.mjs';
import { film, filmScenes, showText } from './record-scenes.mjs';
import { nameThings } from './scene-setup.mjs';

const PICTURE =
	'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="teal"/></svg>';

describe('filmScenes', () => {
	let browser;
	let dir;
	let site;

	before(async () => {
		dir = mkdtempSync(join(tmpdir(), 'scenes-'));
		writeFileSync(
			join(dir, 'index.html'),
			'<button>Go</button><p>jo@company.io</p><script>if (localStorage.seen) document.querySelector("button").id = "stored"</script>',
		);
		browser = await openTestBrowser();
		site = await serveFolder(dir);
	});

	after(async () => {
		await Promise.all([browser?.close(), site?.stop()]);
		rmSync(dir, { recursive: true, force: true });
	});

	it('keeps the terminal short when a later scene shows what the command made', async () => {
		const pieces = Array.from({ length: 6 }, (_, index) => ({ at: 1000 * (index + 1), text: `line ${index}\n` }));
		const scene = {
			kind: 'cli',
			title: 'x',
			recording: { command: 'make', status: 0, ms: 6000, redacted: [], pieces },
		};
		const { clips } = await filmScenes(browser, [{ ...scene, made: ['a.html'] }, scene]);
		const [brief, whole] = clips.map(({ length }) => length);

		assert.ok(brief < 5200, `${brief} ms`);
		assert.ok(whole > brief + 2500, `${whole} ms after ${brief} ms`);
	});

	it('films a page that a command made in a smaller window, so that its text is larger in the video', async () => {
		const page = { kind: 'page', title: 'x', url: site.url, steps: [{ action: 'click', selector: 'button' }] };
		const { clips } = await filmScenes(browser, [{ ...page, isResult: true }, page]);

		assert.deepEqual(
			clips.map(({ size }) => [size.width, size.height]),
			[
				[960, 600],
				[1600, 1000],
			],
		);
	});

	it('shows all of a long text and its note in a low window', async () => {
		const page = await browser.newPage({ viewport: { width: 2420, height: 800 } });

		try {
			await showText(page, { note: 'made up for this '.repeat(12) });
			await page.locator('.typed').evaluate((element) => (element.textContent = 'Which one is it? '.repeat(18)));

			const { top, bottom } = await page.locator('.card').evaluate((card) => card.getBoundingClientRect());

			assert.ok(top >= 0 && bottom <= 800, `it goes from ${top} to ${bottom}`);
		} finally {
			await page.close();
		}
	});

	it('films every kind of scene, and types and prints little by little', async () => {
		const recording = {
			command: 'make all',
			status: 0,
			ms: 90_000,
			redacted: [],
			pieces: [{ at: 60_000, text: Array.from({ length: 12 }, (_, line) => `<line ${line}>\n`).join('') }],
		};
		const steps = [
			{ action: 'store', value: 'seen=1' },
			{ action: 'click', selector: '#stored' },
		];
		const { clips, emails } = await filmScenes(browser, [
			{ kind: 'text', title: 'Type this', text: '/go now', note: 'In your agent.' },
			{ kind: 'cli', title: 'It works', recording },
			{ kind: 'page', title: 'A page', change: 'It is new.', url: site.url, steps },
			{ kind: 'picture', title: 'A picture', data: `data:image/svg+xml,${encodeURIComponent(PICTURE)}` },
			{ kind: 'lines', title: 'A text', text: '<b>1</b>\n2\n3' },
		]);

		assert.deepEqual(
			clips.map(({ title, follow }) => [title, follow]),
			[
				['Type this', false],
				['It works', false],
				['A page', true],
				['A picture', false],
				['A text', false],
			],
		);
		assert.deepEqual(
			clips.map(({ change }) => change),
			[undefined, undefined, 'It is new.', undefined, undefined],
		);
		assert.ok(clips[0].frames.length > 6, `${clips[0].frames.length} pictures of typing`);
		assert.ok(clips[1].frames.length > 15, `${clips[1].frames.length} pictures of a command`);
		assert.ok(clips[1].length < 8000, `${clips[1].length} ms`);
		assert.equal(clips[2].log.steps.length, 1);
		assert.ok(clips[2].log.pointer.every(({ at }) => at > 0 && at < clips[2].length));
		assert.ok(emails > 0);

		for (const { frames } of clips) {
			assert.equal(frames[0].at, 0);
			assert.ok(frames.every(({ at }, index) => index === 0 || at >= frames[index - 1].at));
		}
	});

	it('keeps a picture that follows another closely and then stands', async () => {
		const { page, close } = await openPage(browser, { viewport: { width: 320, height: 200 }, motion: true });

		try {
			const { frames } = await film(page, { title: 'x', follow: false }, () =>
				page.evaluate(async () => {
					const paint = (colour) =>
						new Promise((done) => {
							requestAnimationFrame(() => {
								document.body.style.background = colour;
								done();
							});
						});

					await paint('red');
					await paint('lime');
					await new Promise((done) => setTimeout(done, 700));
					await paint('blue');
				}),
			);
			const colours = await page.evaluate(
				async (pictures) => {
					const context = new OffscreenCanvas(1, 1).getContext('2d');
					const seen = [];

					for (const picture of pictures) {
						const image = await createImageBitmap(await (await fetch(picture)).blob());

						context.drawImage(image, 0, 0);

						const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;

						seen.push([red, green, blue].indexOf(Math.max(red, green, blue)));
					}

					return seen;
				},
				frames.map(({ data }) => `data:image/jpeg;base64,${data.toString('base64')}`),
			);

			assert.deepEqual(colours.slice(-2), [1, 2], 'green stands before blue');
		} finally {
			await close();
		}
	});

	it('films a scene at phone size on a touch screen, and the others at the usual size', async () => {
		const answering = await serve((_request, response) =>
			response
				.writeHead(200, { 'content-type': 'text/html' })
				.end('<meta name="viewport" content="width=device-width"><h1>jo@company.io</h1><button>Go</button>'),
		);
		const steps = [{ action: 'click', selector: 'button' }];
		const page = { kind: 'page', title: 'x', url: answering.url, steps };

		try {
			const { clips, emails } = await filmScenes(browser, [{ ...page, size: 'phone' }, page]);

			assert.deepEqual(
				clips.map(({ size }) => [size.width, size.height]),
				[
					[390, 844],
					[1600, 1000],
				],
			);
			assert.ok(emails >= 2, `${emails} addresses`);
		} finally {
			await answering.stop();
		}
	});

	it('leaves no page open when the one at phone size cannot open', async () => {
		const page = { kind: 'page', title: 'x', url: site.url };
		const pages = countPages(browser, { failing: 2 });

		try {
			await assert.rejects(filmScenes(browser, [page, { ...page, size: 'phone' }]), /no room/);
			assert.equal(pages.open(), 0);
		} finally {
			pages.stop();
		}
	});

	it('puts a scene in place before it films, and aims at things where they are then', async () => {
		const map = await serve((_request, response) =>
			response.writeHead(200, { 'content-type': 'text/html' }).end(mapPage({ builds: true })),
		);
		const setup = { about: 'one map', things: THINGS, set: 'game.look(30)', side: 'head' };
		const steps = nameThings([DRAG], THINGS);

		try {
			const { clips } = await filmScenes(browser, [
				{ kind: 'page', title: 'x', url: map.url, steps, size: 'phone', setup },
			]);
			const pressed = clips[0].log.pointer.find(({ down }) => down);

			assert.deepEqual([pressed.x, pressed.y, clips[0].log.isFinger], [120, 120, true]);
		} finally {
			await map.stop();
		}
	});

	it('puts a picture that arrives late back in its place', async () => {
		let deliver;
		const page = {
			viewportSize: () => ({ width: 10, height: 10 }),
			screenshot: async () => Buffer.alloc(0),
			waitForTimeout: async () => {},
			screencast: { start: async ({ onFrame }) => (deliver = onFrame), stop: async () => {} },
		};
		const { frames } = await film(page, { title: 'x', follow: false }, async () => {
			const started = Date.now();

			[100, 300, 200].forEach((after) => deliver({ data: after, timestamp: started + after }));
		});

		assert.deepEqual(
			frames.slice(1).map(({ data }) => data),
			[100, 200, 300],
		);
	});

	it('refuses a page that answers with a server error, and names one that answers with another', async () => {
		const answering = await serve((request, response) =>
			response.writeHead(Number(request.url.slice(1)), { 'content-type': 'text/html' }).end('<h1>Sorry</h1>'),
		);
		const scene = (path) => [{ kind: 'page', title: 'A page', url: `${answering.url}${path}`, steps: [] }];

		try {
			await assert.rejects(filmScenes(browser, scene('/503')), (error) => {
				assert.match(error.message, /^scene 1 \("A page"\): `\/503` answered with status 503/);
				assert.equal(error.step, 'open /503');

				return true;
			});
			assert.deepEqual((await filmScenes(browser, scene('/404'))).answers, ['`/404` answered with status 404']);
		} finally {
			await answering.stop();
		}
	});

	it('names the step when a value cannot be stored', async () => {
		const strict = await serve((_, response) =>
			response
				.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': 'sandbox allow-scripts' })
				.end('<p>x</p>'),
		);
		const steps = [{ action: 'store', value: 'seen=1' }];

		try {
			await assert.rejects(filmScenes(browser, [{ kind: 'page', title: 'x', url: strict.url, steps }]), {
				step: 'store a value for "seen" and load the page again',
			});
		} finally {
			await strict.stop();
		}
	});

	it('names the scene that cannot be shown', async () => {
		const steps = [{ action: 'click', selector: '#gone' }];
		const scenes = [
			{ kind: 'lines', title: 'First', text: 'a' },
			{ kind: 'page', title: 'Second', url: site.url, steps },
		];

		await assert.rejects(filmScenes(browser, scenes), (error) => {
			assert.match(error.message, /^scene 2 \("Second"\): head could not do `click #gone`/);
			assert.equal(error.step, 'click #gone');

			return true;
		});
	});
});
