// Makes one video of filmed clips. It plans every frame first, and then a page draws them one by one without dropping any.
import { around } from '../core/rectangles.mjs';
import { openPage } from './browser.mjs';
import { ease } from './film-steps.mjs';
import { findChanges, measureStillness } from './measure-motion.mjs';
import { toWebm } from './webm.mjs';

/** Frames in each second of the video, and how long one lasts. */
const FPS = 30;
const FRAME_MS = 1000 / FPS;

/** A pause longer than this, in which neither the page nor the pointer moves, is cut down to it. */
const IDLE_MS = 1200;

/** How long a scene takes to slide away, how long the camera moves, and how long a pressed key is shown. */
const SLIDE_MS = 500;
const CAMERA_MS = 750;
const KEY_MS = 900;

/** The closest view of a filmed page, as a share of its width, and the space kept around what it shows. */
const CLOSEST = 0.56;
const MARGIN = 50;

/** A view nearly as wide as the page shows all of it. */
const NEARLY_ALL = 0.88;

/** How much wider than needed a view may be before the camera moves closer. */
const LOOSE = 1.15;

/** How long after a step began its own effect is over, so that what changes later goes on by itself. */
const EFFECT_MS = 2200;

/** The part of a tall thing that has to be in view. */
const TALL_PART = 0.68;

/** Quality of the video, in bits per second, and how often a frame needs no other. */
const BITRATE = 9_000_000;
const KEY_FRAME_MS = 2000;

/** The pointer's height in the video, in pixels. */
const POINTER = 46;

/** Room under the windows for the line that says which data is synthetic. */
const NOTE_HEIGHT = 44;

/**
 * The colours around the windows: the two ends of the background, the title, the other text, and the names of the sides.
 *
 * @typedef {{ background: [string, string], title: string, text: string, sides: [string, string] }} StageColours
 */

/** @type {StageColours} */
const STANDARD = {
	background: ['#dbe7f7', '#c3cfe6'],
	title: '#1f2328',
	text: '#32383f',
	sides: ['#1158c7', '#196c2e'],
};

/** Places of the windows. The title, what is different, and a pressed key stand above them. `alone` is for one clip among pairs. */
const ONE = { width: 1280, height: 854, windows: [{ x: 80, y: 132, width: 1120, height: 700 }] };
const TWO = {
	width: 1960,
	height: 784,
	alone: { x: 12, y: 132, width: 1936, height: 640 },
	windows: [
		{ x: 12, y: 132, width: 960, height: 640, label: 'Before' },
		{ x: 988, y: 132, width: 960, height: 640, label: 'After' },
	],
};

/** The same places for a video with a page at phone size, which is taller than it is wide. */
const ONE_PHONE = { width: 1280, height: 1054, windows: [{ x: 80, y: 132, width: 1120, height: 900 }] };
const TWO_PHONES = {
	width: 1280,
	height: 1036,
	alone: { x: 80, y: 132, width: 1120, height: 880 },
	windows: [
		{ x: 80, y: 132, width: 550, height: 880, label: 'Before' },
		{ x: 650, y: 132, width: 550, height: 880, label: 'After' },
	],
};

const mix = (from, to, part) => from + (to - from) * part;
const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

/** Returns whether a clip shows a page at phone size. */
const isPhone = ({ size }) => size.height > size.width;

/** Returns the largest place in the shape of a clip in the middle of a window. */
function fit(window, size) {
	const scale = Math.min(window.width / size.width, window.height / size.height);
	const [width, height] = [size.width, size.height].map((length) => Math.round(length * scale));

	return {
		...window,
		x: window.x + Math.round((window.width - width) / 2),
		y: window.y + Math.round((window.height - height) / 2),
		width,
		height,
	};
}

/** Returns the places that the clips of one scene play in. */
const placesFor = ({ windows, alone }, clips) =>
	clips.map(({ size }, side) => fit(clips.length === 1 && alone ? alone : windows[side], size));

/** Returns the index of the last entry that is not after `at`, or -1. */
function latest(entries, at) {
	let [low, high] = [0, entries.length];

	while (low < high) {
		const middle = (low + high) >> 1;

		if (entries[middle].at <= at) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}

	return low - 1;
}

/**
 * Cuts dead time out of a scene.
 *
 * @param {number[]} busy When the page or the pointer moved, in order.
 * @param {number} length Length of the scene.
 * @returns {{ from: number, to: number }[]} The parts to keep, in order.
 */
export function cutIdle(busy, length) {
	const parts = [];
	let from = 0;
	let last = 0;

	for (const at of [...busy, length]) {
		if (at - last > IDLE_MS) {
			parts.push({ from, to: last + IDLE_MS / 2 });
			from = at - IDLE_MS / 2;
		}

		last = at;
	}

	return [...parts, { from, to: length }];
}

/**
 * Returns the view of a page that shows a box closely, or the whole width of the page when the box is most of it. Where
 * the box is too tall for the view, the part with `target` is shown, unless all of it `isNeeded`.
 */
function viewOf(box, target, size, shape, isNeeded) {
	const wanted = Math.max(
		size.width * CLOSEST,
		box.width + MARGIN * 2,
		(box.height + MARGIN * 2) * shape * (isNeeded ? 1 : TALL_PART),
	);
	const width = wanted > size.width * NEARLY_ALL ? size.width : wanted;
	const height = width / shape;
	const middle = box.y + (box.height - height) / 2;
	const y = target ? clamp(middle, target.y + target.height + MARGIN - height, target.y - MARGIN) : middle;

	return {
		x: clamp(box.x + (box.width - width) / 2, 0, size.width - width),
		y: clamp(y, 0, Math.max(0, size.height - height)),
		width,
	};
}

/** Returns whether a view shows a box, from not much further away than `closer` does. */
function stillShows(view, box, closer, shape) {
	return (
		view.width < closer.width * LOOSE &&
		box.x >= view.x &&
		box.y >= view.y &&
		box.x + box.width <= view.x + view.width &&
		box.y + box.height <= view.y + view.width / shape
	);
}

/**
 * Returns what one clip shows between a step and the next one: when it begins, what it acts on, and what changes. A clip
 * without that step shows nothing.
 */
function momentOf({ size, length, log }, changes, index) {
	const step = log.steps[index];

	if (!step) {
		return null;
	}

	const { at, box, column } = step;
	const until = log.steps[index + 1]?.at ?? length;
	// A column of the page is shown in its whole width, so that no text is cut.
	const isNarrow = box && column && column.width < size.width * NEARLY_ALL;

	return {
		at,
		used: [...(box ? [box] : []), ...(isNarrow ? [{ ...column, y: box.y, height: box.height }] : [])],
		caused: changes.filter((change) => change.at >= at && change.at < until),
	};
}

/**
 * Plans where the camera looks. For each step it shows what the step acts on together with what changes because of it,
 * and it stays where it is when that is in view already. Two clips that play side by side share one camera, which also
 * keeps in view whatever differs between them, and shows the whole page where that does not fit.
 *
 * @param {Pick<import('./record-scenes.mjs').Clip, 'size' | 'length' | 'log' | 'follow'>[]} clips One clip, or the two of a pair.
 * @param {import('./measure-motion.mjs').Change[][]} changes What changes in each.
 * @param {number} shape Width of a clip's place in the video, divided by its height.
 * @param {import('./measure-motion.mjs').Change[][]} [differences] Where the two clips differ at the end of each step.
 * @returns {{ at: number, x: number, y: number, width: number }[]} The views, each with the time at which the camera
 *     starts to move there. The first is where it starts.
 */
export function planCamera(clips, changes, shape, differences = []) {
	const [{ size, follow }] = clips;
	const isPair = clips.length > 1;
	const views = [{ at: 0, x: 0, y: 0, width: size.width }];

	// All of a page at phone size can be read, so the camera stays.
	if (!follow || isPhone({ size })) {
		return views;
	}

	const look = (at, boxes, box) => {
		if (boxes.length > 0) {
			const shown = around(boxes);
			const view = viewOf(shown, box, size, shape, isPair);

			// What is taller than the view cannot all be shown, so what the step acts on has to be.
			const { y, height } = shown.height > view.width / shape ? (box ?? shown) : shown;
			const needed = { ...shown, y, height };

			if (!stillShows(views.at(-1), needed, view, shape)) {
				views.push({ at, ...view });
			}
		}
	};

	for (let index = 0; index < Math.max(...clips.map(({ log }) => log.steps.length)); index++) {
		const moments = clips.map((clip, side) => momentOf(clip, changes[side], index)).filter(Boolean);
		const at = Math.min(...moments.map((moment) => moment.at));
		const apart = differences[index] ?? [];
		const box = isPair ? null : clips[0].log.steps[index].box;

		look(at, [...moments.flatMap(({ used, caused }) => [...used, ...caused]), ...apart], box);

		const later = moments.flatMap((moment) => moment.caused.filter((change) => change.at > moment.at + EFFECT_MS));

		// After a step that changes the whole page, the camera moves to what goes on changing, such as playback.
		if (views.at(-1).width === size.width && later.length > 0) {
			look(Math.min(...later.map((change) => change.at)), [...later, ...apart], null);
		}
	}

	return views;
}

/** Returns the view at a time, on the way between two views while the camera moves. */
function viewAt(views, at) {
	const index = latest(views, at);
	const to = views[index];

	if (index === 0 || at - to.at >= CAMERA_MS) {
		return to;
	}

	const from = viewAt(views.slice(0, index), to.at);
	const part = ease((at - to.at) / CAMERA_MS);

	return { x: mix(from.x, to.x, part), y: mix(from.y, to.y, part), width: mix(from.width, to.width, part) };
}

/** Returns where the pointer is at a time, or null before it comes in. */
function pointerAt({ pointer, isFinger = false }, at) {
	const index = latest(pointer, at);

	if (index < 0) {
		return null;
	}

	const from = pointer[index];
	const to = pointer[index + 1] ?? from;
	const part = to.at > from.at ? (at - from.at) / (to.at - from.at) : 0;

	return { x: mix(from.x, to.x, part), y: mix(from.y, to.y, part), down: from.down, isFinger };
}

/** Returns the key that was pressed last, while it is shown. */
function keyAt(keys, at) {
	const key = keys[latest(keys, at)];

	return key && at - key.at < KEY_MS ? key.label : null;
}

/** Returns what one window shows at a time of its clip. */
function pictureAt({ clip, views, index }, at) {
	return {
		clip: index,
		frame: latest(clip.frames, at),
		view: viewAt(views, at),
		pointer: pointerAt(clip.log, at),
		key: keyAt(clip.log.keys, at),
	};
}

/**
 * Plans every frame of the video.
 *
 * @param {import('./record-scenes.mjs').Clip[][]} scenes The scenes in order, each with one clip, or two side by side.
 * @param {import('./measure-motion.mjs').Change[][][]} changes What changes in each clip.
 * @param {typeof ONE} stage Where the windows are.
 * @param {import('./measure-motion.mjs').Change[][][]} [differences] Where two clips side by side differ at the end of
 *     each step, by scene.
 * @returns {{ frames: object[], ends: number[], ms: number, changed: number[], cut: boolean }} The frames, when each scene ends,
 *     the length, when a page changes, all in milliseconds, and whether dead time was cut.
 */
export function planFilm(scenes, changes, stage, differences = []) {
	const frames = [];
	const ends = [];
	const changed = [];
	let ms = 0;
	let cut = false;
	let index = 0;
	let before = null;

	for (const [number, clips] of scenes.entries()) {
		const length = Math.max(...clips.map((clip) => clip.length));
		const moves = changes[number].flat().map(({ at }) => at);
		const pointer = clips.flatMap(({ log }) => [...log.pointer, ...log.keys].map(({ at }) => at));
		const parts = cutIdle(
			[...moves, ...pointer].toSorted((a, b) => a - b),
			length,
		);
		const places = placesFor(stage, clips);
		const views = planCamera(clips, changes[number], places[0].width / places[0].height, differences[number]);
		const windows = clips.map((clip) => ({ clip, index: index++, views }));
		const { title, change } = clips[0];
		const show = (at) => ({ title, change, places, pictures: windows.map((window) => pictureAt(window, at)) });

		if (before) {
			for (let at = 0; at < SLIDE_MS; at += FRAME_MS) {
				frames.push({ at: ms + at, slide: ease(at / SLIDE_MS), leaving: before, scene: show(0) });
			}

			ms = frames.length * FRAME_MS;
			changed.push(ms);
		}

		cut ||= parts.length > 1;

		for (const { from, to } of parts) {
			const start = ms;

			for (let at = from; at < to; at += FRAME_MS) {
				frames.push({ at: frames.length * FRAME_MS, scene: show(at) });
			}

			changed.push(...moves.filter((at) => at >= from && at < to).map((at) => start + at - from));
			ms = frames.length * FRAME_MS;
		}

		before = show(length);
		ends.push(ms);
	}

	return { frames, ends, ms, changed: changed.toSorted((a, b) => a - b), cut };
}

/** Finds where the pages of two clips side by side differ once each step has had its effect. */
async function findDifferences(page, clips, urls) {
	const steps = Math.min(...clips.map(({ log }) => log.steps.length));

	if (clips.length === 1 || !clips[0].follow) {
		return [];
	}

	const found = [];

	for (let index = 0; index < steps; index++) {
		const shown = clips.map(({ frames, log, length }, side) => {
			const until = log.steps[index + 1]?.at ?? length;

			return { at: side * FRAME_MS * FPS, url: urls[side][Math.max(0, latest(frames, until))] };
		});

		found.push(await findChanges(page, shown, clips[0].size));
	}

	return found;
}

/** Draws the frames and encodes them. Runs inside the page, so it uses nothing from this file. */
async function drawFrames({ frames, stage, colours, synthetic, sources, pointer, bitrate, keyFrameMs }) {
	const { width, height, windows } = stage;
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext('2d', { alpha: false });
	const chunks = [];
	const pictures = new Map();
	const background = context.createLinearGradient(0, 0, width, height);
	const arrow = new Path2D('M0 0 L0 15.8 L3.9 12.4 L6.6 18.6 L8.9 17.6 L6.3 11.6 L11.4 11.6 Z');
	const drawFinger = (x, y, isDown) => {
		context.beginPath();
		context.arc(x, y, pointer * (isDown ? 0.42 : 0.5), 0, 2 * Math.PI);
		context.fillStyle = isDown ? 'rgb(9 105 218 / .5)' : 'rgb(31 35 40 / .2)';
		context.fill();
		context.lineWidth = isDown ? 4 : 2.5;
		context.strokeStyle = isDown ? '#fff' : 'rgb(255 255 255 / .85)';
		context.stroke();
	};
	const toBase64 = (bytes) => {
		let text = '';

		for (let index = 0; index < bytes.length; index += 32_768) {
			text += String.fromCharCode(...bytes.subarray(index, index + 32_768));
		}

		return btoa(text);
	};
	const encoder = new VideoEncoder({
		output(chunk) {
			const bytes = new Uint8Array(chunk.byteLength);

			chunk.copyTo(bytes);
			chunks.push({ at: chunk.timestamp / 1000, key: chunk.type === 'key', data: toBase64(bytes) });
		},
		error(error) {
			throw error;
		},
	});

	background.addColorStop(0, colours.background[0]);
	background.addColorStop(1, colours.background[1]);
	encoder.configure({ codec: 'vp8', width, height, bitrate, framerate: 30 });

	const load = (clip, frame) => {
		const url = sources[clip][frame];

		if (!pictures.has(url)) {
			pictures.set(
				url,
				fetch(url)
					.then((response) => response.blob())
					.then((blob) => createImageBitmap(blob)),
			);
		}

		return pictures.get(url);
	};
	const rounded = (box, radius) => {
		context.beginPath();
		context.roundRect(box.x, box.y, box.width, box.height, radius);
	};

	async function drawPicture({ clip, frame, view, pointer: at, key }, place) {
		const picture = await load(clip, frame);
		const scale = place.width / view.width;

		context.save();
		context.shadowColor = 'rgb(31 35 40 / .28)';
		context.shadowBlur = 28;
		context.shadowOffsetY = 10;
		context.fillStyle = '#fff';
		rounded(place, 14);
		context.fill();
		context.restore();
		context.save();
		rounded(place, 14);
		context.clip();
		context.imageSmoothingQuality = 'high';
		context.drawImage(
			picture,
			view.x,
			view.y,
			view.width,
			place.height / scale,
			place.x,
			place.y,
			place.width,
			place.height,
		);

		if (at?.isFinger) {
			drawFinger(place.x + (at.x - view.x) * scale, place.y + (at.y - view.y) * scale, at.down);
		} else if (at) {
			const x = place.x + (at.x - view.x) * scale;
			const y = place.y + (at.y - view.y) * scale;
			const size = (pointer / 18.6) * (at.down ? 0.82 : 1);

			if (at.down) {
				context.beginPath();
				context.arc(x, y, pointer * 0.62, 0, 2 * Math.PI);
				context.fillStyle = 'rgb(9 105 218 / .28)';
				context.fill();
			}

			context.translate(x, y);
			context.scale(size, size);
			context.shadowColor = 'rgb(0 0 0 / .35)';
			context.shadowBlur = 8;
			context.shadowOffsetY = 3;
			context.fillStyle = '#1f2328';
			context.fill(arrow);
			context.shadowColor = 'transparent';
			context.lineWidth = 1.3;
			context.lineJoin = 'round';
			context.strokeStyle = '#fff';
			context.stroke(arrow);
			context.setTransform(1, 0, 0, 1, 0, 0);
		}

		context.restore();

		if (key) {
			context.font = '600 24px system-ui, sans-serif';

			const wide = context.measureText(key).width + 32;
			const box = { x: place.x + place.width - wide, y: place.y - 41, width: wide, height: 36 };

			context.fillStyle = colours.title;
			rounded(box, 8);
			context.fill();
			context.fillStyle = colours.background[0];
			context.textAlign = 'center';
			context.fillText(key, box.x + wide / 2, box.y + 27);
			context.textAlign = 'left';
		}
	}

	const margin = windows[0].x + 4;

	/** Writes a line from `x` that ends where the windows do at most, moved by `shift` while a scene slides. */
	const write = (text, font, colour, x, y, shift = 0) => {
		context.font = `${font} system-ui, sans-serif`;
		context.fillStyle = colour;
		context.fillText(text, x + shift, y, width - x - margin);
	};

	async function drawScene({ title, change, places, pictures: shown }, shift) {
		write(title, '650 30px', colours.title, margin, 48, shift);

		if (change) {
			write(change, '22px', colours.text, margin, 82, shift);
		}

		for (const [side, picture] of shown.entries()) {
			const place = { ...places[side], x: places[side].x + shift };

			if (place.label) {
				context.font = '650 24px system-ui, sans-serif';
				context.fillStyle = colours.sides[side];
				context.fillText(place.label, place.x + 4, place.y - 14);
			}

			await drawPicture(picture, place);
		}
	}

	let drawn = '';
	let lastKey = -Infinity;

	for (const [index, frame] of frames.entries()) {
		const { at, slide, leaving, scene } = frame;
		const looks = JSON.stringify([slide, scene]);

		// A frame that looks like the one before it is not needed: that one stays until the next.
		if (looks === drawn && index < frames.length - 1) {
			continue;
		}

		drawn = looks;
		context.fillStyle = background;
		context.fillRect(0, 0, width, height);

		if (leaving) {
			await drawScene(leaving, -slide * width);
			await drawScene(scene, (1 - slide) * width);
		} else {
			await drawScene(scene, 0);
		}

		if (synthetic) {
			write(synthetic, 'italic 20px', colours.text, margin, height - 18);
		}

		const picture = new VideoFrame(canvas, { timestamp: Math.round(at) * 1000 });
		const key = at - lastKey >= keyFrameMs;

		encoder.encode(picture, { keyFrame: key });
		picture.close();
		lastKey = key ? at : lastKey;

		while (encoder.encodeQueueSize > 4) {
			await new Promise((done) => encoder.addEventListener('dequeue', done, { once: true }));
		}

		for (const url of [...pictures.keys()].slice(0, -6)) {
			pictures.get(url).then((old) => old.close());
			pictures.delete(url);
		}
	}

	await encoder.flush();

	return chunks;
}

/**
 * Makes the video.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {import('./record-scenes.mjs').Clip[][]} scenes The scenes in order, each with one clip, or two side by side. Scenes of both kinds can
 *     follow each other.
 * @param {{ synthetic?: string, bitrate?: number, colours?: StageColours }} [options] Which data in it is synthetic, which it says
 *     all the time, its quality in bits per second, and the colours around the windows.
 * @returns {Promise<{ webm: Buffer, seconds: number, ends: number[], cut: boolean, stillness: import('./measure-motion.mjs').Stillness, unused: string[] }>}
 *     The video, its length, when each scene ends, whether dead time was cut, how much of it stands still, and the titles
 *     of the scenes with a page on which nothing changes.
 */
export async function makeVideo(browser, scenes, { synthetic, bitrate = BITRATE, colours = STANDARD } = {}) {
	const isPair = scenes.some((together) => together.length > 1);
	const [one, two] = scenes.flat().some(isPhone) ? [ONE_PHONE, TWO_PHONES] : [ONE, TWO];
	const layout = isPair ? two : one;
	const stage = { ...layout, height: layout.height + (synthetic ? NOTE_HEIGHT : 0) };
	const clips = scenes.flat();
	const sources = clips.map(({ frames }, clip) => frames.map((_, frame) => `http://localhost/${clip}/${frame}`));
	const { page, close } = await openPage(browser, { viewport: { width: 400, height: 300 } });

	try {
		// The encoder works only on a page with an address, and localhost is one that nothing has to serve.
		await page.route('http://localhost/**', (route) => {
			const [clip, frame] = new URL(route.request().url()).pathname.split('/').slice(1).map(Number);

			return frame === undefined
				? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>stage</title>' })
				: route.fulfill({ contentType: 'image/jpeg', body: clips[clip].frames[frame].data });
		});
		await page.goto('http://localhost/');

		const found = [];

		for (const [index, { frames, size }] of clips.entries()) {
			found.push(
				await findChanges(
					page,
					frames.map(({ at }, frame) => ({ at, url: sources[index][frame] })),
					size,
				),
			);
		}

		let next = 0;
		const changes = scenes.map((side) => side.map(() => found[next++]));
		const differences = [];

		next = 0;

		for (const together of scenes) {
			differences.push(
				await findDifferences(
					page,
					together,
					together.map(() => sources[next++]),
				),
			);
		}

		const { frames, ends, ms, changed, cut } = planFilm(scenes, changes, stage, differences);
		const chunks = await page.evaluate(drawFrames, {
			frames,
			stage,
			colours,
			synthetic,
			sources,
			pointer: POINTER,
			bitrate,
			keyFrameMs: KEY_FRAME_MS,
		});
		const webm = toWebm(
			chunks.map(({ at, key, data }) => ({ at, key, data: Buffer.from(data, 'base64') })),
			{ width: stage.width, height: stage.height, ms },
		);

		return {
			webm,
			seconds: ms / 1000,
			ends: ends.map((end) => end / 1000),
			cut,
			stillness: measureStillness(changed, ms),
			unused: scenes
				.filter((side, index) => side[0].follow && changes[index].flat().length === 0)
				.map(([{ title }]) => title),
		};
	} finally {
		await close();
	}
}
