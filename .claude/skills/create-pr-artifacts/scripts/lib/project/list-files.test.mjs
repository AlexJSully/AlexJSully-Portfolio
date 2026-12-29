import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { isOwn, listFiles } from './list-files.mjs';

const root = mkdtempSync(join(tmpdir(), 'list-files-'));

after(() => rmSync(root, { recursive: true, force: true }));

describe('listFiles', () => {
	it('lists the files nearest to the folder first, without what is installed, built or hidden', () => {
		for (const path of [
			'src/deep/a.ts',
			'src/b.ts',
			'c.md',
			'node_modules/x/i.js',
			'dist/o.js',
			'.git/HEAD',
			'.github/a.yml',
		]) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			writeFileSync(join(root, path), '');
		}

		assert.deepEqual(listFiles(root), ['c.md', 'src/b.ts', 'src/deep/a.ts']);
		assert.deepEqual(listFiles(root, ['.github']), ['c.md', '.github/a.yml', 'src/b.ts', 'src/deep/a.ts']);
	});
});

describe('isOwn', () => {
	it('leaves out what is in a folder of installed, built or hidden files, unless that folder is named', () => {
		const paths = ['src/a.ts', '.eslintrc', 'src/dist/a.js', '.github/a.yml'];

		assert.deepEqual(
			paths.filter((path) => isOwn(path)),
			['src/a.ts', '.eslintrc'],
		);
		assert.deepEqual(
			paths.filter((path) => isOwn(path, ['.github'])),
			['src/a.ts', '.eslintrc', '.github/a.yml'],
		);
	});
});
