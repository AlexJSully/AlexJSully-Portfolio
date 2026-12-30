// Finds what a command on screen reads that no viewer has seen: files and folders which were made off camera.
import { posix } from 'node:path';
import { isInside } from './checker.mjs';
import { readCommandLine } from './command-line.mjs';

/**
 * Returns whether a path is a folder, or is inside one.
 *
 * @param {string} path The path.
 * @param {string} folder The folder, without a slash at its end.
 * @returns {boolean} Whether it is.
 */
export const isWithin = (path, folder) => path === folder || path.startsWith(`${folder}/`);

/**
 * Writes a path in the one way in which paths are compared.
 *
 * @param {string} path The path.
 * @returns {string} The same path, without dots and without a slash at its end.
 */
export const plainPath = (path) => posix.normalize(path).replace(/(?<=.)\/$/, '');

/** Returns the words that a program is given, without its options and without the name of the task that it does. */
function givenTo({ words }) {
	const parts = words.flatMap((word) => word.split(/=(.*)/s)).filter((word) => word && !word.startsWith('-'));

	return /[./]/.test(parts[0] ?? '') ? parts : parts.slice(1);
}

/**
 * Returns the paths that a command line gives to the programs that do its work. The programs themselves are left out.
 *
 * @param {string} command The command line.
 * @returns {string[]} The paths, relative to the folder that the line starts in. Some of the words may name no file.
 */
export function givenPathsIn(command) {
	return readCommandLine(command).flatMap(({ programs, variables, folder }) => {
		const words = [
			...programs.slice(-1).flatMap(givenTo),
			...variables.map((set) => set.slice(set.indexOf('=') + 1)),
		];

		return words
			.filter((word) => word && isInside(word))
			.map((word) => plainPath(posix.join(folder, word)))
			.filter((path) => path !== '.' && isInside(path));
	});
}

/**
 * Finds the first path that a scene's command reads, that was made off camera, and that no scene before it showed.
 *
 * @param {{ kind: string, command?: string, path?: string }[]} scenes The scenes of a demo.
 * @param {number} index Which of them runs the command.
 * @param {(path: string) => boolean} isMade Whether a path was made off camera.
 * @returns {string | undefined} The path, or `undefined`.
 */
export function findUnseen(scenes, index, isMade) {
	const { kind, command } = scenes[index];

	if (kind !== 'cli' || typeof command !== 'string') {
		return undefined;
	}

	const shown = scenes
		.slice(0, index)
		.filter((scene) => scene.kind === 'input' && typeof scene.path === 'string')
		.map(({ path }) => plainPath(path));
	const wasShown = (path) => shown.some((seen) => isWithin(path, seen) || isWithin(seen, path));

	return givenPathsIn(command).find((path) => isMade(path) && !wasShown(path));
}
