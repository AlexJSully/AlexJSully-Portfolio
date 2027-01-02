// Keeps what a command prints within what the tools of every agent show, because the rest is cut or has to be read again.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The most characters that a command prints. The smallest limit known of a tool is 20,480 bytes. */
export const MAX_OUTPUT = 18_000;

/** The room for the line that says where the rest is. */
const NOTE = 300;

/** The longest last line that is kept. */
const LONGEST_END = 1000;

/**
 * Cuts a text at the end of a line, once it is longer than a command may print, and keeps all of it in a file. The last line
 * stays, because it holds what the model has to keep in mind.
 *
 * @param {string} text The text.
 * @param {string | undefined} dir The folder of the run, or nothing when there is none to keep the text in.
 * @returns {string} The text, or its start, the place of the whole, and its last line.
 */
export function fitOutput(text, dir) {
	if (Buffer.byteLength(text) <= MAX_OUTPUT) {
		return text;
	}

	const last = text.trimEnd().split('\n').at(-1);
	const end = Buffer.byteLength(last) <= LONGEST_END ? `\n${last}` : '';
	const start = Buffer.from(text)
		.subarray(0, MAX_OUTPUT - NOTE - Buffer.byteLength(end))
		.toString('utf8');
	const kept = start.slice(0, Math.max(start.lastIndexOf('\n'), 0)) || start;

	if (!dir) {
		return `${kept}\n[cut, because it is too long to print]${end}`;
	}

	const file = join(dir, 'logs', 'output.txt');

	writeFileSync(file, text);

	return `${kept}\n[cut after line ${kept.split('\n').length}; the rest is in ${file}]${end}`;
}
