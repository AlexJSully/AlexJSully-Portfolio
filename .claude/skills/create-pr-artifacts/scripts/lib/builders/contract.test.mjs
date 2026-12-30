import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { PULL } from '../../test-support/pull-request.mjs';
import { makePage } from '../../test-support/recorded.mjs';
import { commitDir } from '../project/commits.mjs';
import { measureContract } from './contract.mjs';

const at = (name) => ({ name, signature: name, file: 'a.ts', lines: [2, 2] });
const RENAMED = {
	covers: ['menu'],
	where: 'The module',
	notice: 'build',
	find: 'oldName',
	use: 'newName',
	action: 'Call `newName` instead',
	calls: { before: 'oldName()', after: 'newName()' },
	ifNothing: 'The import fails.',
	what: 'Names the second line.',
	before: at('oldName'),
	after: at('newName'),
};

let run;

beforeEach(() => {
	run = { ...PULL, dir: mkdtempSync(join(tmpdir(), 'contract-')), terms: [], sources: {} };
});

afterEach(() => rmSync(run.dir, { recursive: true, force: true }));

/** Writes a file of the head commit as GitHub has it. */
function writeFile(path, text) {
	const file = join(commitDir(run.dir, 'head'), path);

	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, text);
}

/** Looks for what is left of the old names, and draws the page. */
function make(...entries) {
	const form = { summary: 'One is renamed.', entries };

	return makePage('contract', run, form, measureContract(run, form));
}

describe('measureContract', () => {
	it('says nothing of other files while the code is not there to search', async () => {
		const { text, measured, summary } = await make(RENAMED);

		assert.deepEqual(measured, { left: [null] });
		assert.equal(summary, '1 edit to look for in your code');
		assert.doesNotMatch(text, /this repository|This repository/);
	});

	it('finds where the repository still has a name that is gone, once its code is there', async () => {
		writeFile('a.ts', 'one\nnewName\n');
		assert.match((await make(RENAMED)).text, /The old name is nowhere else in this repository/);

		writeFile('docs/use.md', 'Call it:\noldName()\n');

		const { text, measured } = await make(RENAMED);

		assert.deepEqual(measured.left, [[{ path: 'docs/use.md', line: 2 }]]);
		assert.match(text, /the old name is still in <a [^>]*\/docs\/use\.md#L2-L2"/);
	});

	it('leaves out a file that the build of the project made', async () => {
		writeFile('a.ts', 'one\nnewName\n');
		mkdirSync(join(run.dir, 'head', 'lib'), { recursive: true });
		writeFileSync(join(run.dir, 'head', 'lib', 'made.js'), 'oldName()\n');
		writeFileSync(join(run.dir, 'head.downloaded'), 'x');

		assert.deepEqual((await make(RENAMED)).measured.left, [[]]);
	});

	it('looks for no name that still works, that has only changed, or that is new', async () => {
		writeFile('a.ts', 'one\nnewName\n');
		writeFile('docs/use.md', 'oldName()\n');

		const added = { ...RENAMED, before: undefined };
		const changed = { ...RENAMED, notice: 'safe', before: at('newName') };
		const { measured } = await make({ ...RENAMED, stillWorks: { file: 'a.ts', lines: [1, 1] } }, added, changed);

		assert.deepEqual(measured.left, [null, null, null]);
	});
});
