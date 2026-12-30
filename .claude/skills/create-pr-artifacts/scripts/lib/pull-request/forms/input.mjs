// Asks of each input whether it is synthetic data or the project's own code, because a page says so where it shows it.
import { isInside } from './checker.mjs';

/** The most files that one input names. */
export const MAX_INPUT_FILES = 5;

/** Ends the name of a file that holds records, and never code, docs or settings. */
const RECORDS = /\.(?:csv|tsv|jsonl|ndjson|parquet|avro|sqlite3?|db|dump|hl7|dcm|xlsx?|ods|mbox|eml|vcf|log)$/i;

/**
 * Checks what is said of an input: synthetic data, the project's own code with its files, or that nothing is read.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ synthetic?: unknown, files?: unknown }} input Whether it is synthetic, and the files of the head commit it reads.
 * @param {{ synthetic: string, files: string }} at Paths of both in the data.
 * @param {(side: string, path: string) => Promise<string | null>} getFile Reads a file of a commit.
 */
export async function checkInput(check, { synthetic, files = [] }, at, getFile) {
	const listed = check.list(files, at.files, 0, MAX_INPUT_FILES);

	if (![true, false, null].includes(synthetic)) {
		check.add(
			at.synthetic,
			`must be true for synthetic data, false for the project's own code, docs or settings that \`${at.files.split('.').at(-1)}\` names, or null where nothing is read`,
		);
	} else if (synthetic === false && listed.length === 0) {
		check.add(
			at.files,
			'names no file: name the code, docs or settings of the head commit that are the input. For anything else, write synthetic data and say so',
		);
	} else if (synthetic === null && listed.length > 0) {
		check.add(at.synthetic, `says that nothing is read, and \`${at.files.split('.').at(-1)}\` names files`);
	}

	await Promise.all(
		listed.map(async (file, index) => {
			const path = `${at.files}[${index}]`;

			if (!isInside(file)) {
				check.add(path, "must be a path from the repository's root");
			} else if (synthetic === false && RECORDS.test(file)) {
				check.add(path, `${file} holds records; write synthetic ones of the same form in their place`);
			} else if ((await getFile('head', file)) === null) {
				check.add(path, `${file} is not in the head commit`);
			}
		}),
	);
}
