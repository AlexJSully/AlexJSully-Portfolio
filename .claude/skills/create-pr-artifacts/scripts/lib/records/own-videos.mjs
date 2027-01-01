// Knows the demo videos that this skill recorded, by what they hold, whatever their name is now.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RUN_PREFIX } from '../core/run-state.mjs';
import { sumOf } from './record.mjs';

/** The folders of a run that hold its demo, as it was recorded, as a draft, and finished. */
const FOLDERS = ['media', 'draft', 'out'];

/** The name of a video file. */
export const VIDEO_FILE = /\.(?:mp4|webm|mov)$/i;

/** Returns the paths of the demo videos of every run on this computer. */
function ownVideos(folder) {
	return readdirSync(folder)
		.filter((name) => name.startsWith(RUN_PREFIX))
		.flatMap((name) => FOLDERS.map((part) => join(folder, name, part)))
		.filter((part) => existsSync(part))
		.flatMap((part) => readdirSync(part).map((name) => join(part, name)))
		.filter((path) => VIDEO_FILE.test(path));
}

/**
 * Returns whether a video is a demo that a run on this computer recorded, also when it was copied or renamed.
 *
 * @param {string} file The video.
 * @param {string} [folder] The folder that holds the runs.
 * @returns {boolean} Whether it is.
 */
export function isOwnVideo(file, folder = tmpdir()) {
	const { size } = statSync(file);
	const alike = ownVideos(folder).filter((path) => statSync(path).size === size);

	if (alike.length === 0) {
		return false;
	}

	const sum = sumOf(readFileSync(file));

	return alike.some((path) => sumOf(readFileSync(path)) === sum);
}
