import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SIZES_STYLE, changedFiles, renderFiles, renderSizes } from './sizes.mjs';

describe('changedFiles', () => {
	it('lists added, removed and resized files, the largest change first', () => {
		const size = (gzip) => ({ gzip, count: 1 });
		const files = changedFiles(
			{ 'same.js': size(5), 'gone.js': size(10), 'grew.js': size(1) },
			{ 'same.js': size(5), 'grew.js': size(100), 'fresh.css': size(3) },
		);

		assert.deepEqual(
			files.map(({ name }) => name),
			['grew.js', 'gone.js', 'fresh.css'],
		);
	});
});

describe('changedFiles, when a build renames files', () => {
	it('pairs the files of a folder that a build renames', () => {
		const base = { 'static/oldBuildName/manifest.js': { gzip: 5, count: 1 } };
		const head = { 'static/newBuildName/manifest.js': { gzip: 7, count: 1 } };

		assert.deepEqual(changedFiles(base, head), [{ name: 'static/*/manifest.js', base: 5, head: 7, count: 1 }]);
	});

	it('compares renamed files of a folder together, and leaves a plain new file alone', () => {
		const size = (gzip) => ({ gzip, count: 1 });
		const files = changedFiles(
			{ 'chunks/3c5b17.js': size(100), 'chunks/*.js': size(50) },
			{ 'chunks/77ab1.js': size(110), 'chunks/*.js': size(50), 'media/new.png': size(9) },
		);

		assert.deepEqual(files, [
			{ name: 'chunks/*.js', base: 150, head: 160, count: 2 },
			{ name: 'media/new.png', base: 0, head: 9, count: 1 },
		]);
	});

	it('never joins a removed test file with new code', () => {
		const files = changedFiles({ 'a.test.js': { gzip: 9, count: 1 } }, { 'b.js': { gzip: 5, count: 1 } });

		assert.deepEqual(
			files.map(({ name }) => name),
			['a.test.js', 'b.js'],
		);
	});
});

describe('renderSizes', () => {
	it('writes two different sizes so that they read as different, and says what its switch is for', () => {
		const size = (gzip) => ({ JavaScript: { raw: 9_000_000, gzip } });
		const html = renderSizes('By kind', size(1_204_000), size(1_196_000));

		assert.equal(html.match(/1\.204 MB/g).length, 2);
		assert.equal(html.match(/1\.196 MB/g).length, 2);
		assert.equal(html.match(/9\.00 MB/g).length, 4);
		assert.match(html, /id="unit-gzip" aria-label="Size of the files: Compressed"/);
		assert.match(html, /id="unit-raw" aria-label="Size of the files: Uncompressed"/);
	});

	it('outlines the bar before the change and fills the one after it', () => {
		assert.match(SIZES_STYLE, /\.bar--base\{[^}]*border:2px solid var\(--older\)[^}]*\}/);
		assert.doesNotMatch(/\.bar--base\{[^}]*\}/.exec(SIZES_STYLE)[0], /background:var\(--older\)/);
	});

	it('draws both commits on one scale, and colours each kind by how it changed', () => {
		const html = renderSizes(
			'By kind',
			{ JavaScript: { raw: 9, gzip: 1000 }, CSS: { raw: 9, gzip: 100 } },
			{ JavaScript: { raw: 9, gzip: 1500 }, CSS: { raw: 9, gzip: 90 } },
		);

		assert.match(html, /tone--worse"><div class="line" data-tip="JavaScript, before: 1,000 bytes">/);
		assert.match(html, /tone--better"><div class="line" data-tip="CSS, before: 100 bytes">/);
		assert.match(html, /JavaScript, before: 1,000 bytes"><div class="bar bar--base" style="--w:66\.67%"/);
		assert.match(html, /JavaScript, after: 1,500 bytes"><div class="bar bar--head" style="--w:100\.00%"/);
	});
});

describe('renderFiles', () => {
	const file = (name, base, head) => ({ name, base, head, count: 1 });

	it('names new and removed files, and colours each change', () => {
		const html = renderFiles([file('new.js', 0, 40), file('gone.js', 30, 0), file('grew.js', 100, 105)]);

		assert.match(html, /change--worse">\+40 B, new</);
		assert.match(html, /change--better">−30 B, removed</);
		assert.match(html, /change--worse">\+5 B \(\+5\.0%\)</);
	});

	it('counts the files it leaves out, and is empty for a single file', () => {
		const files = Array.from({ length: 7 }, (_, index) => file(`${index}.js`, 1, 9 - index));

		assert.match(renderFiles(files), /2 more files changed by less/);
		assert.equal(renderFiles(files.slice(0, 1)), '');
	});
});
