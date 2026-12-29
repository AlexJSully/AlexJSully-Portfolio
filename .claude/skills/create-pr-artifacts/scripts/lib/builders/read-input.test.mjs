import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { FAKE_SECRET } from '../../test-support/fake-secret.mjs';
import { chooseRows, readInput } from './read-input.mjs';

const DRAFT = `{\n\t"url": "/draft",\n\t"status": "draft"\n}\n`;
const LOOK = '"status": "draft"';
const FILES = {
	'guide/package/patient.json': '{ "status": "active" }',
	'guide/drafts/patient.json': DRAFT,
	'guide/long.txt': Array.from({ length: 60 }, (_, line) => `line ${line + 1}`).join('\n'),
	'guide/wide.json': `{${'"a":1,'.repeat(100)}${LOOK}${',"b":2'.repeat(100)}}`,
	'guide/secret.txt': `token ${FAKE_SECRET}\nplain`,
	'guide/empty.txt': '\n',
	'guide/image.bin': 'a\0b',
	'guide/node_modules/x/index.js': 'x',
	'outside.txt': 'x',
};

let run;

before(() => {
	const dir = mkdtempSync(join(tmpdir(), 'input-'));

	for (const [path, text] of Object.entries(FILES)) {
		mkdirSync(dirname(join(dir, 'head', 'web', path)), { recursive: true });
		writeFileSync(join(dir, 'head', 'web', path), text);
	}

	run = { dir, app: { dir: 'web', env: { DB_TOKEN: FAKE_SECRET } } };
});

after(() => rmSync(run.dir, { recursive: true, force: true }));

/** Reads one file of an input. */
const read = (file, look, path = 'guide') => readInput(run, { path, open: [{ file, look }] }, 'head');

/** Packs the folder of the guide. */
function pack(name, ...what) {
	const cwd = join(run.dir, 'head', 'web', 'guide');

	execFileSync('tar', ['-czf', `../${name}`, ...what], { cwd });
}

describe('readInput', () => {
	it('lists a folder without installed packages, and shows the line that matters', async () => {
		const { path, rows, more, opened } = await read('drafts/patient.json', LOOK);

		assert.equal(path, 'guide');
		assert.equal(more, 0);
		assert.ok(!rows.some(({ name }) => name === 'node_modules'));
		assert.deepEqual(rows.slice(0, 2), [
			{ path: 'drafts', name: 'drafts', depth: 0, isFolder: true },
			{ path: 'drafts/patient.json', name: 'patient.json', depth: 1, isFolder: false },
		]);
		assert.deepEqual(opened, [
			{
				file: 'drafts/patient.json',
				from: 1,
				lines: ['{', '  "url": "/draft",', '  "status": "draft"', '}'],
				look: 2,
			},
		]);
	});

	it('reads an archive as it reads a folder, however its members are named', async () => {
		pack('plain.tgz', 'package', 'drafts');
		pack('dotted.tgz', './package', './drafts');

		const [plain, dotted] = [
			await read('drafts/patient.json', LOOK, 'plain.tgz'),
			await read('drafts/patient.json', LOOK, 'dotted.tgz'),
		];

		assert.deepEqual(plain.rows, dotted.rows);
		assert.deepEqual(
			plain.rows.map(({ path }) => path),
			['drafts', 'drafts/patient.json', 'package', 'package/patient.json'],
		);
		assert.equal(plain.opened[0].lines[2], '  "status": "draft"');
	});

	it('shows only the part of a long file and of a long line that matters', async () => {
		const [long] = (await read('long.txt', 'line 40')).opened;
		const [wide] = (await read('wide.json', LOOK)).opened;

		assert.equal(long.lines.length, 16);
		assert.equal(long.lines[long.look], 'line 40');
		assert.equal(long.from + long.look, 40);
		assert.ok(wide.lines[0].length <= 111 && wide.lines[0].includes(LOOK), wide.lines[0]);
	});

	it('identifies every file by all that it holds, in a folder as in an archive', async () => {
		pack('whole.tgz', 'package', 'drafts', 'image.bin');

		const folder = (await read('drafts/patient.json', LOOK)).contents;
		const archive = (await read('drafts/patient.json', LOOK, 'whole.tgz')).contents;

		assert.deepEqual([...archive.keys()].sort(), ['drafts/patient.json', 'image.bin', 'package/patient.json']);
		assert.ok([...archive].every(([path, content]) => folder.get(path) === content));
		assert.equal(new Set(archive.values()).size, 3);
		assert.ok(!folder.has('node_modules/x/index.js'));
	});

	it('takes the folder of the commit, which is another one on each side, for no difference', async () => {
		const guide = (side) => join(run.dir, side, 'web', 'made');

		for (const side of ['base', 'head']) {
			mkdirSync(guide(side), { recursive: true });
			writeFileSync(join(guide(side), 'config.txt'), `root ${join(realpathSync(run.dir), side)}/web`);
		}

		const [base, head] = await Promise.all(
			['base', 'head'].map((side) =>
				readInput(run, { path: 'made', open: [{ file: 'config.txt', look: 'root' }] }, side),
			),
		);

		assert.deepEqual(base.contents, head.contents);
	});

	it('tells files apart that differ in one byte that is not text, or only in the folder that they name', async () => {
		const web = join(run.dir, 'head', 'web');

		mkdirSync(join(web, 'bytes'));
		writeFileSync(join(web, 'bytes', 'a.txt'), 'here');
		writeFileSync(join(web, 'bytes', 'one.bin'), Buffer.from([0xff]));
		writeFileSync(join(web, 'bytes', 'other.bin'), Buffer.from([0xfe]));
		writeFileSync(join(web, 'bytes', 'root.txt'), `at ${realpathSync(web)}`);
		writeFileSync(join(web, 'bytes', 'web.txt'), 'at /web');
		execFileSync('tar', ['-czf', 'bytes.tgz', '-C', 'bytes', '.'], { cwd: web });

		for (const path of ['bytes', 'bytes.tgz']) {
			const { contents } = await read('a.txt', 'here', path);

			assert.equal(new Set(contents.values()).size, 5, path);
		}
	});

	it('hides a secret value of the application', async () =>
		assert.equal((await read('secret.txt', 'plain')).opened[0].lines[0], 'token [REDACTED]'));

	for (const [what, file, look, path, message] of [
		[
			'an input that is not there',
			'a',
			'a',
			'gone',
			/`gone` is not in the application's folder of the head commit/,
		],
		['a file that is not in it', 'gone.json', 'a', 'guide', /`gone\.json` is not in `guide`/],
		['a line that is not in the file', 'long.txt', 'line 99', 'guide', /no line of `long\.txt` .* `line 99`/],
		['a file without text', 'image.bin', 'a', 'guide', /`image\.bin` is not text/],
		['an empty file', 'empty.txt', 'a', 'guide', /`empty\.txt` is empty/],
		['one file in place of a folder', 'a', 'a', 'outside.txt', /For one file, give its folder as `path`/],
	]) {
		it(`refuses ${what}`, () => assert.rejects(read(file, look, path), message));
	}

	it(
		'follows no link out of the commit',
		{ skip: process.platform === 'win32' && 'Windows asks for a right to make links' },
		async () => {
			writeFileSync(join(run.dir, 'private.txt'), 'x');
			symlinkSync(join(run.dir, 'private.txt'), join(run.dir, 'head', 'web', 'guide', 'link.txt'));
			symlinkSync(run.dir, join(run.dir, 'head', 'web', 'all'));

			await assert.rejects(read('link.txt', 'x'), /`link\.txt` is not in `guide`/);
			await assert.rejects(read('private.txt', 'x', 'all'), /`all` is not in the application's folder/);
		},
	);
});

describe('chooseRows', () => {
	it('keeps the opened files with their folders in a long list, and counts the rest', () => {
		const files = Array.from({ length: 40 }, (_, index) => `a/${String(index).padStart(2, '0')}.json`);
		const { rows, more } = chooseRows([...files, 'z/deep/last.json'], ['z/deep/last.json']);

		assert.equal(rows.length, 14);
		assert.deepEqual(
			rows.slice(-3).map(({ path }) => path),
			['z', 'z/deep', 'z/deep/last.json'],
		);
		assert.equal(more, 30);
	});
});
