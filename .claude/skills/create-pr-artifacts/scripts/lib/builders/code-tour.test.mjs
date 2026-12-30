import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { PULL } from '../../test-support/pull-request.mjs';
import { makePage } from '../../test-support/recorded.mjs';
import { measureCodeTour } from './code-tour.mjs';

const FILES = [
	{ path: 'a.ts', status: 'modified', additions: 1, deletions: 1, patch: '@@ -1,2 +1,2 @@\n one\n-two\n+three' },
	{ path: 'package-lock.json', status: 'modified', additions: 9, deletions: 9, patch: '' },
];
const STOP = { title: 'Parser', file: 'a.ts', lines: [1, 2], note: 'Reads.' };

let run;

before(() => {
	run = { ...PULL, dir: mkdtempSync(join(tmpdir(), 'tour-')), files: FILES, terms: [], sources: {} };
});

after(() => rmSync(run.dir, { recursive: true, force: true }));

/** Reads the lines of some stops, and draws the tour. */
function make(...stops) {
	const form = { summary: 'Changes a line.', stops };
	const getFile = async (side) => (side === 'head' ? 'one\nthree\n' : 'one\ntwo\n');

	return makePage('code-tour', run, form, measureCodeTour(run, form, getFile));
}

describe('measureCodeTour', () => {
	it('reads the lines of each stop from its side, and marks those that the change touches', async () => {
		const { text, measured } = await make(STOP, { ...STOP, title: 'Before', side: 'base' });

		assert.deepEqual(
			measured.stops.map(({ side }) => side),
			['head', 'base'],
		);
		assert.match(text, /class="changed" data-line="2">three/);
		assert.match(text, /class="changed" data-line="2">two/);
		assert.doesNotMatch(text, /class="changed" data-line="1"/);
	});

	it('marks what the change removes from a file under the path that it had before a move', async () => {
		const moved = { ...FILES[0], path: 'src/a.ts', previousPath: 'a.ts', status: 'renamed' };
		const { measured } = await measureCodeTour(
			{ ...run, files: [moved] },
			{
				stops: [
					{ ...STOP, side: 'base' },
					{ ...STOP, file: 'src/a.ts' },
				],
			},
			async (side) => (side === 'head' ? 'one\nthree\n' : 'one\ntwo\n'),
		);

		assert.deepEqual(
			measured.stops.map(({ excerpt }) => excerpt.rows.map(({ changed }) => changed)),
			[
				[false, true],
				[false, true],
			],
		);
	});

	it('lists the files to review, without what a tool writes', async () => {
		const { text } = await make(STOP);

		assert.doesNotMatch(text, /package-lock\.json/);
	});
});
