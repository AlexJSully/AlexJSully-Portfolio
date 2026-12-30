// Films the demo, one video that shows how to use what the pull request changes, and writes the text beside it.
import { copyFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stageColours } from '../../render/colours/look.mjs';
import { renderDemo } from '../../render/demo.mjs';
import { slideshowProblem } from '../browser/measure-motion.mjs';
import { MAX_SECONDS, MAX_VIDEO_BYTES, drawFrames, toPublishedVideo } from '../browser/record-demo.mjs';
import { makeVideo } from '../browser/stage.mjs';
import { CliError } from '../core/cli-error.mjs';
import { withoutMarkers } from '../core/text/markers.mjs';
import { filmDemo } from './film-demo.mjs';

/** The fewest frames to review, of a whole demo and of each scene, where two can miss what happens between them. */
const FEWEST_FRAMES = 8;
const FEWEST_SCENE_FRAMES = 3;

/** Share of the size limit that a video made again aims for, because an encoder only comes close to its bit rate. */
const FITTING_SHARE = 0.85;

/** Throws when a video is too long, or when it is a slideshow. */
function requireDemo({ seconds, ends, stillness, unused }) {
	const lengths = ends.map((end, index) => Math.round(end - (ends[index - 1] ?? 0))).join(', ');

	if (seconds > MAX_SECONDS) {
		throw new CliError(
			`the demo is longer than ${MAX_SECONDS} seconds; its scenes take ${lengths} seconds. Keep only the scenes and steps that show the change`,
		);
	}

	// Cutting a pause short hides a still page from the measurement below.
	if (unused.length > 0) {
		throw new CliError(
			`nothing on the page changes in ${unused.map((title) => `"${title}"`).join(', ')}. Add steps there that use what the pull request changes, or remove the scene`,
		);
	}

	const problem = slideshowProblem(stillness);

	if (problem) {
		throw new CliError(`${problem}. Its scenes take ${lengths} seconds`);
	}
}

/**
 * Returns when the frames to review are, with as many from each scene.
 *
 * @param {number[]} ends Second at which each scene ends.
 * @returns {number[]} Seconds, in order.
 */
export function frameTimes(ends) {
	const perScene = Math.max(FEWEST_SCENE_FRAMES, Math.ceil(FEWEST_FRAMES / ends.length));

	return ends.flatMap((end, index) => {
		const start = ends[index - 1] ?? 0;

		return Array.from({ length: perScene }, (_, part) => start + ((part + 0.9) / perScene) * (end - start));
	});
}

/**
 * Films the demo, and puts its video beside the draft.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {import('./film-demo.mjs').DemoData & { title: string, summary: string, synthetic?: string }} form What to show, and
 *     which of its data is synthetic.
 * @returns {Promise<{ measured: { compared: boolean, steps: string[], notes: string[], video: string }, video: string, review: string, note: string | null, summary: string }>}
 *     What the text says of the video, the video's path, a picture of its frames for a person to review, why it is not an
 *     MP4, and how much of it moves and where each scene differs from base.
 */
export async function measureDemo(live, form) {
	const recording = join(live.run.dir, 'media', 'demo.webm');
	const { clips, compared, steps, notes, proof } = await filmDemo(live, form);
	const synthetic = form.synthetic && withoutMarkers(form.synthetic);
	const options = { synthetic, colours: stageColours(live.run.look) ?? undefined };
	const made = await makeVideo(live.browser, clips, options);
	const { seconds, ends, cut, stillness } = made;

	requireDemo(made);
	writeFileSync(recording, made.webm);

	const folder = join(live.run.dir, 'draft');
	const review = join(live.run.dir, 'review', 'demo.jpg');
	const shrink = async () => {
		const bitrate = Math.floor((FITTING_SHARE * MAX_VIDEO_BYTES * 8) / seconds);

		writeFileSync(recording, (await makeVideo(live.browser, clips, { ...options, bitrate })).webm);
	};
	const { file, note } = await toPublishedVideo(recording, folder, shrink);
	const name = note ? 'demo.webm' : 'demo.mp4';
	const video = join(folder, name);

	writeFileSync(review, await drawFrames(live.browser, recording, frameTimes(ends)));

	if (file !== video) {
		copyFileSync(file, video);
	}

	const motion = `${Math.round(seconds)} s long, something on the page changes in ${Math.round(100 * (1 - stillness.share))}% of it, longest pause ${(stillness.longest / 1000).toFixed(1)} s`;

	return {
		measured: {
			compared,
			steps,
			notes: [
				...notes,
				...(cut ? ['Pauses in which nothing moved are shortened.'] : []),
				...proof.notes,
				`The video is ${Math.round(seconds)} seconds long, silent, and ${Math.ceil(statSync(video).size / 1000)} kB.`,
			],
			video: name,
		},
		video,
		review,
		note,
		summary: `${motion}; ${proof.summary}`,
	};
}

/**
 * Writes the text of the demo.
 *
 * @param {Record<string, any>} pr What the text needs to know about the pull request, with how its application was built and
 *     served.
 * @param {Parameters<typeof measureDemo>[1]} form The filled-in form.
 * @param {Awaited<ReturnType<typeof measureDemo>>['measured']} measured What the record kept.
 * @returns {string} Markdown.
 */
export function drawDemo(pr, form, measured) {
	const { title, summary, synthetic, files, prepare, env, start, scenes } = form;

	return renderDemo(pr, {
		title,
		summary,
		synthetic,
		files,
		prepare,
		env,
		start,
		hasPages: scenes.some(({ kind }) => kind === 'ui'),
		...measured,
	});
}
