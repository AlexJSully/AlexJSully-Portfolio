import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { openPage } from './browser.mjs';
import { film } from './record-scenes.mjs';
import { cutIdle, makeVideo, planCamera, planFilm } from './stage.mjs';

const SIZE = { width: 1600, height: 1000 };
const NOTHING = { pointer: [], steps: [], keys: [] };

/** Returns a clip whose pictures are not looked at. */
const clipOf = (more = {}) => ({
	title: 'x',
	size: SIZE,
	length: 3000,
	frames: [{ at: 0 }, { at: 1000 }],
	log: NOTHING,
	follow: true,
	...more,
});

const STAGE = { width: 1280, height: 854, windows: [{ x: 80, y: 132, width: 1120, height: 700 }] };

describe('cutIdle', () => {
	it('keeps short pauses and cuts the middle out of a long one', () => {
		assert.deepEqual(cutIdle([500, 1000], 2000), [{ from: 0, to: 2000 }]);
		assert.deepEqual(cutIdle([500, 6000], 6500), [
			{ from: 0, to: 1100 },
			{ from: 5400, to: 6500 },
		]);
	});
});

describe('planCamera', () => {
	const box = { x: 100, y: 800, width: 100, height: 40 };
	const stepsOn = (...steps) => ({ ...NOTHING, steps });
	const inView = ({ x, y, width }, shown) =>
		shown.x >= x && shown.y >= y && shown.x + shown.width <= x + width && shown.y + shown.height <= y + width / 1.6;

	const planOne = (clip, changes, shape) => planCamera([clip], [changes], shape);

	it('keeps in one view of both pages what differs between them, or shows them whole', () => {
		const pair = [500, 900].map((at) => clipOf({ log: stepsOn({ at, box }) }));
		const planPair = (difference) => planCamera(pair, [[], []], 1.6, [[difference]]);
		const near = { at: 0, x: 420, y: 700, width: 200, height: 100 };
		const [, close] = planPair(near);

		assert.equal(close.at, 500);
		assert.ok(close.width < 1000 && inView(close, near) && inView(close, box), JSON.stringify(close));

		for (const far of [
			{ at: 0, x: 1500, y: 20, width: 100, height: 60 },
			{ at: 0, x: 60, y: 0, width: 100, height: 60 },
		]) {
			assert.deepEqual(planPair(far), [{ at: 0, x: 0, y: 0, width: 1600 }]);
		}
	});

	it('moves to what a step uses together with what it changes', () => {
		const change = { at: 700, x: 300, y: 600, width: 200, height: 100 };
		const views = planOne(clipOf({ log: stepsOn({ at: 500, box }) }), [change], 1.6);

		assert.deepEqual(views[0], { at: 0, x: 0, y: 0, width: 1600 });
		assert.equal(views[1].at, 500);
		assert.ok(views[1].width < 1000);
		assert.ok(inView(views[1], box) && inView(views[1], change));
	});

	it('stays where it is while the next step is in view', () => {
		const next = { ...box, x: 200 };

		assert.equal(planOne(clipOf({ log: stepsOn({ at: 500, box }, { at: 1500, box: next }) }), [], 1.6).length, 2);
	});

	it('keeps what a step uses in view when its effect is too tall for the view', () => {
		const top = { x: 400, y: 270, width: 90, height: 30 };
		const change = { at: 700, x: 660, y: 300, width: 30, height: 700 };
		const views = planOne(clipOf({ log: stepsOn({ at: 500, box: top }) }), [change], 1.6);

		assert.ok(inView(views[1], top), JSON.stringify(views[1]));
	});

	it('shows a column of the page in its whole width, and no column as wide as the page', () => {
		const viewFor = (column) => planOne(clipOf({ log: stepsOn({ at: 500, box, column }) }), [], 1.6)[1];
		const { x, width } = viewFor({ x: 50, width: 1000 });

		assert.ok(x <= 50 && x + width >= 1050);
		assert.ok(viewFor({ x: 0, width: 1600 }).width < 1000);
	});

	it('moves to what goes on changing after a step that changed the whole page', () => {
		const all = { at: 1500, x: 0, y: 0, width: 1600, height: 1000 };
		const playing = [3000, 3500, 4000].map((at) => ({ at, x: 300, y: 300, width: 200, height: 100 }));
		const views = planOne(clipOf({ length: 5000, log: stepsOn({ at: 500, box }) }), [all, ...playing], 1.6);

		assert.deepEqual(
			views.map(({ at }) => at),
			[0, 3000],
		);
		assert.ok(views[1].width < 1000 && inView(views[1], playing[0]));
	});

	it('does not move over a card or a terminal', () => {
		assert.equal(planOne(clipOf({ follow: false, log: stepsOn({ at: 500, box }) }), [], 1.6).length, 1);
	});
});

describe('planFilm', () => {
	it('slides scenes into each other, and says when each ends and when a page changes', () => {
		const scenes = [[clipOf()], [clipOf({ title: 'y', change: 'It is new.' })]];
		const change = { at: 1000, x: 0, y: 0, width: 9, height: 9 };
		const { frames, ends, ms, changed, cut } = planFilm(scenes, [[[change]], [[change]]], STAGE);

		assert.equal(ends.at(-1), ms);
		assert.equal(cut, true);
		assert.ok(ms > 4000 && ms < 6000, `${ms} ms`);
		assert.equal(changed.length, 3);
		assert.ok(
			frames.some(
				({ slide, leaving, scene }) =>
					slide > 0 && leaving.title === 'x' && scene.title === 'y' && scene.change === 'It is new.',
			),
		);
		assert.ok(frames.every(({ at }, index) => index === 0 || at > frames[index - 1].at));
	});

	it('shows the pointer, and a pressed key for a moment', () => {
		const log = {
			...NOTHING,
			pointer: [
				{ at: 100, x: 0, y: 0, down: false },
				{ at: 200, x: 100, y: 50, down: true },
			],
			keys: [{ at: 300, label: 'Tab' }],
		};
		const { frames } = planFilm([[clipOf({ log })]], [[[]]], STAGE);
		const pictures = frames.map(({ scene }) => scene.pictures[0]);

		assert.equal(pictures[0].pointer, null);
		assert.ok(pictures.some(({ pointer }) => pointer && pointer.x > 0 && pointer.x < 100));
		assert.equal(pictures.at(-1).pointer.x, 100);
		assert.ok(pictures.some(({ key }) => key === 'Tab'));
		assert.equal(pictures.at(-1).key, null);
	});
});

describe('makeVideo', () => {
	it('keeps the edge of both pages on screen when only that differs beside the button that is pressed', async () => {
		const clips = [];

		for (const colour of ['red', 'lime']) {
			const { page, close } = await openPage(browser, { viewport: { width: 960, height: 640 }, motion: true });

			await page.setContent(
				`<style>body{margin:0}i{position:absolute;right:0;bottom:0;width:60px;height:60px;background:${colour}}</style><i></i><button style="position:absolute;left:0;top:0">Go</button>`,
			);
			clips.push(
				await film(page, { title: 'x', follow: true }, async () => {
					const at = Date.now();

					await page.evaluate(() => (document.querySelector('button').textContent = 'Gone'));

					return { pointer: [], keys: [], steps: [{ at, box: { x: 0, y: 0, width: 60, height: 30 } }] };
				}),
			);
			await close();
		}

		const { webm } = await makeVideo(browser, [clips]);

		assert.deepEqual(
			(
				await play(webm, [
					[950, 750],
					[1926, 750],
				])
			).colours,
			['red', 'lime'],
		);
	});

	it('shows a pressed key above the window, where it covers nothing of the page', async () => {
		const clip = await filmColour('red', {}, { width: 960, height: 640 });
		const { log, length } = clip;
		const { webm } = await makeVideo(browser, [
			[{ ...clip, log: { ...log, keys: [{ at: length - 500, label: 'Shift+Tab' }] } }],
		]);
		const middle = Array.from({ length: 34 }, (_, row) => [640, 140 + row * 20]);

		assert.deepEqual([...new Set((await play(webm, middle)).colours)], ['red']);
		assert.notDeepEqual(
			await colourAt(webm, [1130, 106]),
			await colourAt((await makeVideo(browser, [[clip]])).webm, [1130, 106]),
		);
	});

	let browser;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser?.close());

	/** Films a page that turns into one colour. */
	async function filmColour(colour, about = {}, viewport = SIZE) {
		const { page, close } = await openPage(browser, { viewport, motion: true });

		await page.setContent('<h1>Before</h1>');

		const clip = await film(page, { title: 'x', follow: true, ...about }, () =>
			page.evaluate((shown) => {
				document.body.style.background = shown;
			}, colour),
		);

		await close();

		return clip;
	}

	/** Opens a video at some seconds from its start, or from its end when that is below zero. Returns a frame to read. */
	async function openFrame(webm, seconds) {
		const player = await browser.newPage();

		return player.evaluateHandle(
			async ({ source, seconds }) => {
				const video = document.createElement('video');
				const happens = (name) => new Promise((done) => video.addEventListener(name, done, { once: true }));
				const loaded = happens('loadeddata');

				video.src = source;
				await loaded;

				const moved = happens('seeked');

				video.currentTime = seconds < 0 ? video.duration + seconds : seconds;
				await moved;

				const { duration, videoWidth: width, videoHeight: height } = video;
				const context = new OffscreenCanvas(width, height).getContext('2d');

				context.drawImage(video, 0, 0);

				return { context, duration, width, height };
			},
			{ source: `data:video/webm;base64,${webm.toString('base64')}`, seconds },
		);
	}

	/** Returns the length of a video, its size, and the colour at each of some points at a time, by default near its end. */
	async function play(webm, points, seconds = -0.1) {
		const frame = await openFrame(webm, seconds);

		return frame.evaluate(
			({ context, duration, width, height }, points) => ({
				duration,
				size: [width, height],
				colours: points.map((point) => {
					const [red, green] = context.getImageData(...point, 1, 1).data;

					return red > 200 && green < 60 ? 'red' : green > 200 && red < 60 ? 'lime' : `${red},${green}`;
				}),
			}),
			points,
		);
	}

	/** Returns the exact colour of a point near the end of a video. */
	const colourAt = async (webm, point) =>
		(await openFrame(webm, -0.1)).evaluate(
			({ context }, [x, y]) => [...context.getImageData(x, y, 1, 1).data],
			point,
		);

	/** Counts the dark points at the start of a video, where its lines stand, and reads the colour of its last window. */
	async function look(webm) {
		const frame = await openFrame(webm, 0.1);

		return frame.evaluate(({ context, width, height }) => {
			const inkIn = (top, bottom) => {
				const { data } = context.getImageData(0, top, width, bottom - top);

				return data.filter((value, index) => index % 4 === 0 && value < 120).length;
			};

			return {
				height,
				inkOf: { change: inkIn(64, 90), note: inkIn(height - 36, height - 10) },
				colour: context.getImageData(width - 200, 140, 1, 1).data.join(),
			};
		});
	}

	it('makes a video that a browser can play and seek in, and measures how much of it moves', async () => {
		const clip = await filmColour('red');

		const { webm, seconds, stillness, unused } = await makeVideo(browser, [[clip]]);

		assert.deepEqual(unused, []);

		const played = await play(webm, [[640, 400]]);

		assert.deepEqual(played.size, [1280, 854]);
		assert.ok(Math.abs(played.duration - seconds) < 0.1);
		assert.equal(played.colours[0], 'red');
		assert.equal(stillness.longest, 0);
	});

	for (const [layout, colours, size] of [
		['one window', ['red'], SIZE],
		['two windows', ['red', 'lime'], { width: 960, height: 640 }],
	]) {
		it(`writes what is different and what is synthetic around ${layout}, all the time`, async () => {
			const about = { change: 'The page turns into one colour when it is opened.' };
			const clips = [];

			for (const colour of colours) {
				clips.push(await filmColour(colour, about, size));
			}

			const plain = await makeVideo(browser, [clips.map((clip) => ({ ...clip, change: undefined }))]);
			const told = await makeVideo(browser, [clips], { synthetic: 'The colours are synthetic' });
			const [without, shown] = [await look(plain.webm), await look(told.webm)];

			assert.equal(shown.height, without.height + 44);
			assert.equal(without.inkOf.change, 0);
			assert.ok(shown.inkOf.change > 100, `${shown.inkOf.change} dark points`);
			assert.ok(shown.inkOf.note > 100, `${shown.inkOf.note} dark points`);
			assert.equal(shown.colour, without.colour);
		});
	}

	it('shows one clip in the whole width before two clips side by side', async () => {
		const wide = await filmColour('lime', {}, { width: 1210, height: 400 });
		const pair = [await filmColour('red'), await filmColour('lime')];
		const { webm, ends } = await makeVideo(browser, [[wide], pair]);
		const [left, right] = [
			[200, 700],
			[1760, 700],
		];
		const first = await play(webm, [left, right], ends[0] - 0.2);

		assert.deepEqual(first.size, [1960, 784]);
		assert.deepEqual(first.colours, ['lime', 'lime']);
		assert.deepEqual((await play(webm, [left, right])).colours, ['red', 'lime']);
	});

	it('takes the colours of a project around the windows', async () => {
		const colours = {
			background: ['#00ff00', '#00ff00'],
			title: '#000000',
			text: '#000000',
			sides: ['#000000', '#000000'],
		};
		const { webm } = await makeVideo(browser, [[await filmColour('red')]], { colours });

		assert.deepEqual((await play(webm, [[20, 500]])).colours, ['lime']);
	});

	it('shows pages at phone size as tall as the video allows, alone and side by side', async () => {
		const phone = { width: 390, height: 844 };
		const [red, lime] = [await filmColour('red', {}, phone), await filmColour('lime', {}, phone)];
		const alone = await play((await makeVideo(browser, [[red]])).webm, [
			[640, 500],
			[640, 990],
			[300, 500],
		]);
		const pair = await play((await makeVideo(browser, [[red, lime]])).webm, [
			[355, 990],
			[925, 990],
			[640, 500],
		]);

		assert.deepEqual(
			[alone.size, pair.size],
			[
				[1280, 1054],
				[1280, 1036],
			],
		);
		assert.deepEqual(alone.colours.slice(0, 2), ['red', 'red']);
		assert.deepEqual(pair.colours.slice(0, 2), ['red', 'lime']);
		assert.ok(![alone, pair].some(({ colours }) => ['red', 'lime'].includes(colours[2])));
	});

	it('draws a fingertip around the point on a phone, and an arrow from the point elsewhere', async () => {
		const clip = await filmColour('red', {}, { width: 390, height: 844 });
		// The point is in the middle of the window. An arrow leaves what is on its left alone.
		const besidePointer = async (isFinger) => {
			const pointer = [0, clip.length].map((at) => ({ at, x: 195, y: 422, down: true }));
			const { webm } = await makeVideo(browser, [[{ ...clip, log: { ...clip.log, pointer, isFinger } }]]);

			return (await play(webm, [[633, 578]])).colours[0];
		};

		assert.equal(await besidePointer(false), 'red');
		assert.notEqual(await besidePointer(true), 'red');
	});

	it('shows two clips side by side', async () => {
		const { webm } = await makeVideo(browser, [[await filmColour('red'), await filmColour('lime')]]);
		const { size, colours } = await play(webm, [
			[490, 430],
			[1470, 430],
		]);

		assert.deepEqual(size, [1960, 784]);
		assert.deepEqual(colours, ['red', 'lime']);
	});
});
