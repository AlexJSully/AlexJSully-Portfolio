// Makes a page the way a build does, for the tests of what measures and draws an artifact.
import assert from 'node:assert/strict';
import { drawRecord } from '../lib/records/draw.mjs';
import { keep, readKept, recordOf } from '../lib/records/record.mjs';
import { mainOf } from './pull-request.mjs';

/** Returns the last heading of a page or of Markdown that starts a section. */
const lastHeading = (text) =>
	text.includes('<main>') ? mainOf(text).split('<h2').at(-1) : text.split('\n## ').at(-1).split('\n')[0];

/**
 * Keeps what was measured in a file, and draws the page from that file alone. Every page has to come out the same twice, and
 * to end with how it was made.
 *
 * @template {{ measured: any }} Made
 * @param {string} name The artifact.
 * @param {Record<string, any>} run The run, whose folder exists.
 * @param {Record<string, any>} form The filled-in form.
 * @param {Made | Promise<Made>} measuring What measures it.
 * @returns {Promise<Made & { text: string }>} What was measured, and the page.
 */
export async function makePage(name, run, form, measuring) {
	const made = await measuring;
	const sum = keep(run.dir, name, recordOf(name, run, { form, measured: made.measured }));
	const text = drawRecord(readKept(run.dir, name, sum));

	assert.equal(drawRecord(readKept(run.dir, name, sum)), text, 'the same record gives the same page');
	assert.match(lastHeading(text), /How this was made, and how to repeat it/);

	return { ...made, text };
}
