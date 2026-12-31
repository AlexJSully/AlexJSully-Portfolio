import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL } from '../../test-support/pull-request.mjs';
import { renderOutcome } from './outcome.mjs';

const GIVEN = { services: [], files: [{ path: 'demo/now.mjs', text: 'x' }] };
const RESULT = {
	outcome: { unchanged: { command: 'node demo/now.mjs' } },
	recorded: { before: { text: 'pages 3', exit: 0 }, after: { text: 'pages 6', exit: 0 }, edited: null, runs: 3 },
};
const EDIT = {
	outcome: { ...RESULT.outcome, edited: { command: 'node demo/edited.mjs' } },
	recorded: {
		...RESULT.recorded,
		after: { text: 'TypeError: count is gone', exit: 1 },
		edited: { text: 'pages 6', exit: 0 },
	},
};
const render = (entry) => renderOutcome(PULL, entry, GIVEN, 2);

/** Returns the headings of the blocks, without their tags. */
const headingsOf = (html) => [...html.matchAll(/<h5>(.*?)<\/h5>/g)].map(([, text]) => text.replace(/<[^>]+>/g, ''));

describe('renderOutcome', () => {
	it('puts what came out before and after beside each other, marks what differs, and says what ran', () => {
		const html = render(RESULT);

		assert.deepEqual(headingsOf(html), ['Before this pull request', 'After it, if you change nothing']);
		assert.match(html, /pages <mark>3<\/mark>[\s\S]*pages <mark>6<\/mark>/);
		assert.match(html, /Run <code translate="no">node demo\/now\.mjs<\/code>\./);
		assert.match(html, /aria-label="Before: what comes out, change 2"/);
		assert.match(html, /What comes out depends on files that were written for this page\./);
	});

	it('adds what the edited code gave, and says which run ended with an error', () => {
		const html = render(EDIT);

		assert.deepEqual(headingsOf(html), [
			'Before this pull request',
			'After it, if you change nothing✗Ends with an error',
			'After it, with your edit',
		]);
		assert.match(html, /count is gone[\s\S]*pages <mark>6<\/mark>/);
		assert.match(html, /With your edit: Run <code translate="no">node demo\/edited\.mjs/);
	});

	it('says in words when the edit gives what is already there', () => {
		const giving = (text) => render({ ...EDIT, recorded: { ...EDIT.recorded, edited: { text, exit: 0 } } });

		assert.match(giving('pages 3'), /The same as before this pull request\./);
		assert.match(giving('TypeError: count is gone'), /The same as without the edit\./);
	});

	it('shows that nothing came out, and why nothing was recorded', () => {
		assert.match(
			render({ ...RESULT, recorded: { ...RESULT.recorded, before: { text: '', exit: 0 } } }),
			/\(nothing\)/,
		);
		assert.match(
			render({ outcome: { notRun: 'It needs a `licence`.' }, recorded: null }),
			/was not recorded: It needs a <code translate="no">licence<\/code>\./,
		);
		assert.match(render({ ...RESULT, recorded: null }), /because the code of this pull request did not run/);
	});
});
