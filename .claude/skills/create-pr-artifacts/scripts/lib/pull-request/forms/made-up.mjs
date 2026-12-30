// Asks of each input whether it is real or made up, because a page has to say so where it shows the input.
import { isInside } from './checker.mjs';

/** The most files that one input names. */
export const MAX_INPUT_FILES = 5;

/**
 * Checks what is said of an input: made up, real with the files it is from, or that nothing is read.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ madeUp?: unknown, files?: unknown }} input Whether it is made up, and the files of the head commit it is from.
 * @param {{ madeUp: string, files: string }} at Paths of both in the data.
 * @param {(side: string, path: string) => Promise<string | null>} getFile Reads a file of a commit.
 */
export async function checkInput(check, { madeUp, files = [] }, at, getFile) {
	const listed = check.list(files, at.files, 0, MAX_INPUT_FILES);

	if (![true, false, null].includes(madeUp)) {
		check.add(
			at.madeUp,
			`must be true for made-up input, false for real input that \`${at.files.split('.').at(-1)}\` names, or null where nothing is read`,
		);
	} else if (madeUp === false && listed.length === 0) {
		check.add(at.files, 'names no file: real input is in a file of the head commit. Else say that it is made up');
	} else if (madeUp === null && listed.length > 0) {
		check.add(at.madeUp, `says that nothing is read, and \`${at.files.split('.').at(-1)}\` names files`);
	}

	await Promise.all(
		listed.map(async (file, index) => {
			const path = `${at.files}[${index}]`;

			if (!isInside(file)) {
				check.add(path, "must be a path from the repository's root");
			} else if ((await getFile('head', file)) === null) {
				check.add(path, `${file} is not in the head commit`);
			}
		}),
	);
}
