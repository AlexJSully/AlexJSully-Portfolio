// Measures when and where a filmed page changes, so that the stage can follow it and a slideshow is not taken for a demo.

/** A pause that a viewer does not notice between two actions. A longer one counts as still. */
const NOTICED_MS = 1500;

/** How long the end may stay still, so that the result can be read. */
const ENDING_MS = 2000;

/** The longest that nothing may change, and the largest share of a demo in which nothing may change. */
const LONGEST_STILL_MS = 2200;
const MOST_STILL = 0.5;

/** How often a clip is looked at. */
const EVERY_MS = 100;

/** Size at which pictures are compared, which is enough to see one letter appear. */
const COMPARED = { width: 320, height: 200 };

/** How different a point has to be, out of 255, and how many points make a change. A blinking text cursor is less. */
const DIFFERENT = { level: 24, points: 7 };

/**
 * When something on a page changed, and where.
 *
 * @typedef {{ at: number, x: number, y: number, width: number, height: number }} Change
 */

/** Compares a clip's pictures in order. Runs inside the page, so it uses nothing from this file. */
async function compareFrames({ urls, size, compared, different }) {
	const canvas = new OffscreenCanvas(compared.width, compared.height);
	const context = canvas.getContext('2d', { willReadFrequently: true });
	const scale = { x: size.width / compared.width, y: size.height / compared.height };
	const changes = [];
	let last = null;

	for (const { at, url } of urls) {
		const picture = await createImageBitmap(await (await fetch(url)).blob(), {
			resizeWidth: compared.width,
			resizeHeight: compared.height,
			resizeQuality: 'medium',
		});

		context.drawImage(picture, 0, 0);
		picture.close();

		const { data } = context.getImageData(0, 0, compared.width, compared.height);
		let [points, left, top, right, bottom] = [0, compared.width, compared.height, 0, 0];

		for (let index = 0; last && index < data.length; index += 4) {
			const isDifferent = [0, 1, 2].some(
				(channel) => Math.abs(data[index + channel] - last[index + channel]) > different.level,
			);

			if (isDifferent) {
				const x = (index / 4) % compared.width;
				const y = Math.floor(index / 4 / compared.width);

				points += 1;
				left = Math.min(left, x);
				top = Math.min(top, y);
				right = Math.max(right, x + 1);
				bottom = Math.max(bottom, y + 1);
			}
		}

		if (points >= different.points) {
			changes.push({
				at,
				x: left * scale.x,
				y: top * scale.y,
				width: (right - left) * scale.x,
				height: (bottom - top) * scale.y,
			});
		}

		// Small changes add up until they count, as letters do that are typed one by one.
		if (!last || points >= different.points) {
			last = data;
		}
	}

	return changes;
}

/**
 * Finds the changes in a clip.
 *
 * @param {import('playwright-core').Page} page A page that can load the pictures.
 * @param {{ at: number, url: string }[]} frames The clip's pictures, in order.
 * @param {{ width: number, height: number }} size Size of the pictures.
 * @returns {Promise<Change[]>} The changes, in order.
 */
export function findChanges(page, frames, size) {
	const urls = frames.filter(
		({ at }, index) => Math.floor(at / EVERY_MS) !== Math.floor((frames[index + 1]?.at ?? Infinity) / EVERY_MS),
	);

	return page.evaluate(compareFrames, { urls, size, compared: COMPARED, different: DIFFERENT });
}

/**
 * How much of a video stands still.
 *
 * @typedef {object} Stillness
 * @property {{ from: number, to: number }[]} pauses Noticeable stretches without a change, in milliseconds.
 * @property {number} longest The longest one, in milliseconds.
 * @property {number} share Their share of the video, from 0 to 1.
 */

/**
 * Measures the stretches in which nothing on a page changes. The pointer and the camera do not count, because
 * they move over a still page as well.
 *
 * @param {number[]} times When something changed, in order, in milliseconds.
 * @param {number} length Length of the video, in milliseconds.
 * @returns {Stillness} The result.
 */
export function measureStillness(times, length) {
	const end = Math.max(length - ENDING_MS, times.at(-1) ?? 0);
	const marks = [0, ...times, end];
	const pauses = marks
		.slice(1)
		.map((to, index) => ({ from: marks[index], to }))
		.filter(({ from, to }) => to - from > NOTICED_MS);
	const lengths = pauses.map(({ from, to }) => to - from);

	return {
		pauses,
		longest: Math.max(0, ...lengths),
		share: lengths.reduce((sum, ms) => sum + ms, 0) / length,
	};
}

/**
 * Says why a video is a slideshow, or returns null when it is not.
 *
 * @param {Stillness} stillness The result of {@link measureStillness}.
 * @returns {string | null} The reason, with the seconds that are still.
 */
export function slideshowProblem({ pauses, longest, share }) {
	if (longest <= LONGEST_STILL_MS && share <= MOST_STILL) {
		return null;
	}

	const second = (ms) => (ms / 1000).toFixed(1);
	const where = pauses.map(({ from, to }) => `${second(from)} to ${second(to)}`).join(', ');

	return `nothing on the page changes for ${Math.round(share * 100)}% of the demo (seconds ${where}). Moving the pointer does not count. Use what the pull request changes again there, with steps that change what is shown, or make the scene shorter. Do not add steps that have nothing to do with the change`;
}
