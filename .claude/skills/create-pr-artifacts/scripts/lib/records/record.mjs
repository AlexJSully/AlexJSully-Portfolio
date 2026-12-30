// Keeps what was read and measured for an artifact in a file, from which its page is drawn and drawn again.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CliError } from '../core/cli-error.mjs';

/** What a page takes from the run. */
const ABOUT = [
	'repo',
	'number',
	'title',
	'baseRef',
	'baseSha',
	'headSha',
	'madeWith',
	'look',
	'site',
	'app',
	'screen',
	'scene',
	'sources',
	'terms',
	'versions',
	'served',
	'syntax',
];

/**
 * What one page is drawn from.
 *
 * @typedef {object} PageRecord
 * @property {string} name The artifact.
 * @property {Record<string, any>} pr What the page says of the pull request, and how its application ran.
 * @property {Record<string, any>} form The filled-in form.
 * @property {any} measured What the scripts read and measured.
 */

/**
 * Returns the SHA-256 of some bytes.
 *
 * @param {string | Buffer} bytes The bytes.
 * @returns {string} The sum, in hexadecimal digits.
 */
export const sumOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Throws for a value that JSON would change without a word, since the page would then show something else. */
function requirePlain(value, path) {
	const isPlain =
		value === null ||
		value === undefined ||
		['string', 'boolean'].includes(typeof value) ||
		Number.isFinite(value) ||
		Array.isArray(value) ||
		[Object.prototype, null].includes(Object.getPrototypeOf(value));

	if (!isPlain) {
		throw new TypeError(
			`${path} cannot be kept in a record: ${Object.prototype.toString.call(value)} ${String(value)}`,
		);
	}

	if (value && typeof value === 'object') {
		Object.entries(value).forEach(([key, inner]) => requirePlain(inner, `${path}.${key}`));
	}
}

/**
 * Puts together what a page is drawn from.
 *
 * @param {string} name The artifact.
 * @param {Record<string, any>} run The run, with what this artifact takes in place of what the others do.
 * @param {{ form: Record<string, any>, measured: any }} content The filled-in form, and what was measured.
 * @returns {PageRecord} The record.
 */
export function recordOf(name, run, { form, measured }) {
	const files = run.files.map(({ path, status, additions, deletions }) => ({ path, status, additions, deletions }));

	return { name, pr: { ...Object.fromEntries(ABOUT.map((key) => [key, run[key]])), files }, form, measured };
}

/**
 * Returns the path of a file with something that a run keeps.
 *
 * @param {string} dir The run's folder.
 * @param {string} name What it is called.
 */
export const fileOf = (dir, name) => join(dir, 'records', `${name}.json`);

/**
 * Writes something that a run keeps.
 *
 * @param {string} dir The run's folder.
 * @param {string} name What it is called.
 * @param {any} value What to keep.
 * @returns {string} The sum of what was written, by which a change to the file shows.
 * @throws {TypeError} When JSON cannot hold it.
 */
export function keep(dir, name, value) {
	requirePlain(value, name);

	const text = `${JSON.stringify(value, null, '\t')}\n`;

	mkdirSync(join(dir, 'records'), { recursive: true });
	writeFileSync(fileOf(dir, name), text);

	return sumOf(text);
}

/**
 * Reads something that a run keeps, and refuses it when it is not what was written.
 *
 * @param {string} dir The run's folder.
 * @param {string} name What it is called.
 * @param {string} sum The sum that `keep` returned.
 * @returns {any} What was kept.
 * @throws {CliError} When the file is gone, or was changed since.
 */
export function readKept(dir, name, sum) {
	const file = fileOf(dir, name);
	const text = existsSync(file) ? readFileSync(file, 'utf8') : null;

	if (text === null || sumOf(text) !== sum) {
		throw new CliError(`${file} is ${text === null ? 'gone' : 'not what build wrote'}. Run build again.`);
	}

	return JSON.parse(text);
}

/**
 * Returns whether a file that a run keeps is still what was written.
 *
 * @param {string} dir The run's folder.
 * @param {string} name What it is called.
 * @param {string} [sum] The sum that `keep` returned.
 * @returns {boolean} Whether it is.
 */
export function isKept(dir, name, sum) {
	const file = fileOf(dir, name);

	return Boolean(sum) && existsSync(file) && sumOf(readFileSync(file)) === sum;
}
