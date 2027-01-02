import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { NEVER } from '../../test-support/build-run.mjs';
import { startExample } from '../../test-support/example-site.mjs';
import { PULL } from '../../test-support/pull-request.mjs';
import { makePage } from '../../test-support/recorded.mjs';
import { CliError } from '../core/cli-error.mjs';
import { commitDir } from '../project/commits.mjs';
import { measureContract } from './contract.mjs';

const at = (name) => ({ name, signature: name, file: 'a.ts', lines: [2, 2] });
const RENAMED = {
	covers: ['menu'],
	where: 'The module',
	notice: 'build',
	find: 'oldName',
	use: 'newName',
	calls: { before: 'oldName()', after: 'newName()' },
	affects: 'Code that imports it.',
	action: 'Rename it.',
	ifNothing: 'The import fails.',
	outcome: { notRun: 'It needs a licence.' },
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

	return makePage('contract', run, form, measureContract(run, form, NEVER));
}

describe('measureContract', () => {
	it('says nothing of other files while the code is not there to search', async () => {
		const { text, measured, summary } = await make(RENAMED);

		assert.deepEqual(measured, { left: [null], outcomes: [null] });
		assert.equal(summary, 'Breaking: 1 edit in your code');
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

describe('what the code of a caller gives', () => {
	/** A project whose renamed function counts pages in another way, and that ignores an option without a word. */
	const PROJECT = {
		base: 'exports.count = (text, { format } = {}) => ({ pages: text.length, ...(format && { format }) });',
		head: "exports.countPages = exports.sum = (text) => ({ pages: text.length * 2 });\nexports.count = (text) => { if (text === 'gone') throw new Error('count is gone'); return { pages: text.length * 2 }; };",
	};
	const program = (body) => `const api = require('../api.cjs'); ${body}`;
	const prints = (call) => program(`console.log(JSON.stringify(api.${call}));`);
	const PROGRAMS = {
		'now.cjs': prints("count('abc')"),
		'gone.cjs': program("console.log(JSON.stringify(api.count(process.argv[2] ?? (api.sum ? 'gone' : 'abcd'))));"),
		'edited.cjs': prints("countPages('abcd')"),
		'same.cjs': program('console.log(typeof api.count);'),
		'typed.cjs': program("console.log(api.sum ? 'it counts words' : 'it counts pages');"),
		'clock.cjs': program("console.log(process.hrtime.bigint().toString(2), JSON.stringify(api.count('abc')));"),
	};
	const RESULT = {
		...RENAMED,
		notice: 'result',
		impact: 'behaviour',
		find: 'count',
		use: undefined,
		calls: { before: "count('abc')" },
		after: at('oldName'),
	};
	const runs = (file) => ({ command: `node demo/${file}` });
	const files = Object.entries(PROGRAMS).map(([name, text]) => ({ path: `demo/${name}`, text }));
	let example;

	before(async () => {
		example = await startExample();

		for (const [side, text] of Object.entries(PROJECT)) {
			mkdirSync(join(example.live.run.dir, side, 'demo'), { recursive: true });
			writeFileSync(join(example.live.run.dir, side, 'api.cjs'), text);

			for (const file of files) {
				writeFileSync(join(example.live.run.dir, side, file.path), file.text);
			}
		}
	});
	after(() => example.stop());

	const play = (entry, more = {}, getLive = async () => example.live) => {
		const form = { summary: 'It counts in another way.', files, entries: [entry], ...more };

		return makePage('contract', example.live.run, form, measureContract(example.live.run, form, getLive));
	};
	const playing = (file, entry = RESULT, edited = undefined) =>
		play({ ...entry, outcome: { unchanged: runs(file), ...(edited && { edited: runs(edited) }) } });

	it('records the same code on both commits, and shows both beside each other', async () => {
		const { text, measured, isPartial } = await playing('now.cjs');
		const [{ before: was, after: now, edited, runs: counted }] = measured.outcomes;

		assert.deepEqual(
			[was, now],
			[
				{ text: '{"pages":3}', exit: 0 },
				{ text: '{"pages":6}', exit: 0 },
			],
		);
		assert.equal(edited, null);
		assert.equal(counted, 3);
		assert.equal(isPartial, false);
		assert.match(text, /<mark>3<\/mark>[\s\S]*<mark>6<\/mark>/);
	});

	it('records the edited code on the commit that has what it uses', async () => {
		const { measured } = await playing('gone.cjs', { ...RENAMED, notice: 'run' }, 'edited.cjs');
		const [{ before: was, after: now, edited }] = measured.outcomes;

		assert.equal(was.text, '{"pages":4}');
		assert.equal(now.exit, 1);
		assert.match(now.text, /count is gone/);
		assert.equal(edited.text, '{"pages":8}');
	});

	it('refuses code that gives the same on both commits, or something else in every run', async () => {
		await assert.rejects(playing('same.cjs'), /entries\[0\]\.outcome.*gives the same on both commits.*function/s);
		await assert.rejects(playing('clock.cjs'), /gives something else in every run/);
	});

	it('refuses what comes out when the program itself holds it', async () => {
		await assert.rejects(playing('typed.cjs'), /"it counts pages" is written in the program/);
	});

	it('refuses a notice that the run does not bear out, and an edit that does not work', async () => {
		await assert.rejects(
			playing('now.cjs', { ...RENAMED, notice: 'run' }, 'edited.cjs'),
			/`notice` is `run`, and the unchanged code ends without an error on the head commit/,
		);
		await assert.rejects(
			playing('gone.cjs', { ...RENAMED, notice: 'silent' }, 'edited.cjs'),
			/`notice` is `silent`, and the unchanged code ends with an error on the head commit.*count is gone/s,
		);
		await assert.rejects(
			playing('gone.cjs', { ...RENAMED, notice: 'run' }, 'gone.cjs'),
			/the edited code ends with an error on the head commit/,
		);
	});

	it('runs nothing where the form says why, and says that on the page', async () => {
		const { text, measured } = await play(RENAMED, {}, NEVER);

		assert.deepEqual(measured.outcomes, [null]);
		assert.match(text, /What comes out was not recorded: It needs a licence\./);
	});

	it('makes the page without what comes out when the code may not run, unless a sentence rests on it', async () => {
		const refuse = async () => {
			throw new CliError('nobody approved it');
		};
		const entry = { ...RESULT, outcome: { unchanged: runs('now.cjs') } };
		const { text, measured, summary, isPartial } = await play(entry, {}, refuse);

		assert.deepEqual(measured.outcomes, [null]);
		assert.equal(isPartial, true);
		assert.match(summary, /; without what comes out: nobody approved it$/);
		assert.match(text, /What comes out was not recorded, because the code of this pull request did not run\./);
		await assert.rejects(play({ ...entry, affects: 'Everyone.[^run]' }, {}, refuse), /a sentence names \[\^run\]/);
	});
});
