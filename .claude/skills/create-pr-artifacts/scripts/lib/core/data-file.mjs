// Reads what a model wrote about a pull request: one file for what all artifacts share, and one for each artifact.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CliError, EXIT } from './cli-error.mjs';

/** The file of a run that holds what the artifacts share, and the folder that holds a file for each of them. */
export const DATA = 'data.json';
export const PARTS_FOLDER = 'data';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Reads one file. */
function readJson(file) {
	const text = readFileSync(file, 'utf8');

	try {
		return { file, text, data: JSON.parse(text) };
	} catch (error) {
		throw new CliError(`${file} is not valid JSON: ${error.message}`, EXIT.invalidData);
	}
}

/** Adds the sources of one artifact to those of the others. */
function addSources(all, sources, from, main) {
	for (const [name, source] of Object.entries(sources)) {
		if (Object.hasOwn(all, name) && !isDeepStrictEqual(all[name], source)) {
			throw new CliError(
				`${from}: \`sources\` describes "${name}" in another way than ${main} or an earlier file does; give it another name`,
				EXIT.invalidData,
			);
		}

		all[name] = source;
	}
}

/** Joins the files into one object, in which each artifact stands under its name. */
function joinParts(main, parts) {
	const data = { ...main.data };

	for (const part of parts) {
		const name = basename(part.file, '.json');

		if (!isObject(part.data)) {
			throw new CliError(`${part.file} must hold one JSON object, the form of ${name}`, EXIT.invalidData);
		}

		if (part.data.terms !== undefined && !Array.isArray(part.data.terms)) {
			throw new CliError(`${part.file}: \`terms\` must be a list`, EXIT.invalidData);
		}

		if (Object.hasOwn(data, name)) {
			throw new CliError(`${name} is both in ${main.file} and in ${part.file}; keep one`, EXIT.invalidData);
		}

		const { sources, terms, ...form } = part.data;

		if (sources !== undefined) {
			data.sources = { ...data.sources };
			addSources(data.sources, sources, part.file, main.file);
		}

		if (terms !== undefined) {
			const known = data.terms ?? [];

			data.terms = [...known, ...terms.filter((term) => !known.some((one) => isDeepStrictEqual(one, term)))];
		}

		data[name] = form;
	}

	return data;
}

/**
 * Reads the data of a run.
 *
 * @param {{ dir: string }} run The run.
 * @returns {{ place: string, text: string, data: any }} Where it is, all of its text, and what it holds, with each artifact
 *     under its name.
 * @throws {CliError} When the main file is missing, a file is not JSON, or two files contradict each other.
 */
export function readDataFile({ dir }) {
	const file = join(dir, DATA);
	const folder = join(dir, PARTS_FOLDER);

	if (!existsSync(file)) {
		throw new CliError(`Write ${file} first, in the form that \`collect\` printed.`, EXIT.usage);
	}

	const main = readJson(file);
	const names = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.json')) : [];

	if (names.length === 0) {
		return { place: file, text: main.text, data: main.data };
	}

	if (!isObject(main.data)) {
		throw new CliError(`${file} must hold one JSON object`, EXIT.invalidData);
	}

	const parts = names.toSorted().map((name) => readJson(join(folder, name)));

	return {
		place: `${file} and the files in ${folder}`,
		text: [main, ...parts].map(({ file: from, text }) => `${basename(from)}\n${text}`).join('\n'),
		data: joinParts(main, parts),
	};
}
