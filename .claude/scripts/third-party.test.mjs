// Tests for `third-party.mjs`, each with a skill folder of its own. Run with `make -f .claude/Makefile test-scripts`.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { LIST, checkThirdParty } from './third-party.mjs';

const LOCK = 'scripts/runtime/package-lock.json';
const ICON = '<svg/>';
const ABOUT = {
	licence: 'MIT',
	url: 'https://example.com',
	does: 'Draws',
	arrives: 'npm',
	reaches: 'Nothing',
	scan: { date: '2026-12-29', result: 'Nothing found' },
};
const PACKAGE = { name: 'tool', version: '1.2.3', ...ABOUT, integrity: 'sha512-a' };
const PINNED = { name: 'Browser', version: '160', ...ABOUT, pinnedBy: 'tool@1.2.3' };
const DRAWING = {
	name: 'Icons',
	version: '19',
	...ABOUT,
	vendor: 'icons',
	files: { 'mark.svg': createHash('sha256').update(ICON).digest('hex') },
};

let root;

/** Writes a file of the skill, as JSON unless it is text. */
function write(path, content) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content));
}

/** Writes a lockfile with one version of the package. */
const lock = (version, integrity = 'sha512-a') =>
	write(LOCK, { packages: { '': { name: 'runtime' }, 'node_modules/tool': { version, integrity } } });

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'third-party-'));
	write(LIST, [PACKAGE, PINNED, DRAWING]);
	write('README.md', 'tool 1.2.3, Browser 160, Icons 19');
	write('scripts/vendor/icons/mark.svg', ICON);
	lock('1.2.3');
});

afterEach(() => rmSync(root, { recursive: true }));

describe('checkThirdParty', () => {
	it('has nothing to say about what was scanned and is named, or about a skill without anything of others', () => {
		assert.deepEqual(checkThirdParty(root), []);
		assert.deepEqual(checkThirdParty(join(root, 'scripts', 'none')), []);
	});

	it('reports a version that was not scanned, and what that version pins', () => {
		lock('1.2.4');

		assert.deepEqual(checkThirdParty(root), [
			'tool 1.2.3 is not in the lockfile',
			'Browser was scanned as tool@1.2.3 brings it, and another version is locked now',
			'tool 1.2.4 is locked, and this version or its checksum was not scanned',
		]);
	});

	it('reports the same version with another checksum', () => {
		lock('1.2.3', 'sha512-b');

		assert.deepEqual(checkThirdParty(root), [
			'tool 1.2.3 is locked, and this version or its checksum was not scanned',
		]);
	});

	it('reports a package that another one brings', () => {
		const inner = 'node_modules/tool/node_modules/@scope/inner';

		write(LOCK, {
			packages: {
				'node_modules/tool': { version: '1.2.3', integrity: 'sha512-a' },
				[inner]: { version: '1.0.0', integrity: 'sha512-c' },
			},
		});

		assert.deepEqual(checkThirdParty(root), [
			'@scope/inner 1.0.0 is locked, and this version or its checksum was not scanned',
		]);
	});

	it('reports a file that changed, and a folder that no entry is about', () => {
		write('scripts/vendor/icons/mark.svg', '<svg></svg>');
		write('scripts/vendor/other/a.js', '');

		assert.deepEqual(checkThirdParty(root), [
			'scripts/vendor/other is in no entry',
			'scripts/vendor/icons/mark.svg is not the file that was scanned',
		]);
	});

	it('reports a file in the folder of an entry that the entry does not list', () => {
		write('scripts/vendor/icons/LICENSE.txt', 'MIT');
		write('scripts/vendor/icons/more/new.svg', ICON);

		assert.deepEqual(checkThirdParty(root), [`${join('scripts/vendor/icons', 'more', 'new.svg')} was not scanned`]);
	});

	it('reports what the README leaves out, and an entry without a scan or a licence', () => {
		write('README.md', 'tool 1.2.3, Browser 160, Icons');
		write(LIST, [PACKAGE, PINNED, { ...DRAWING, licence: '', scan: undefined }]);

		assert.deepEqual(checkThirdParty(root), [
			'Icons has no licence',
			'Icons was never scanned',
			'README.md does not name Icons 19',
		]);
	});

	it('reports packages without a list', () => {
		rmSync(join(root, LIST));

		assert.deepEqual(checkThirdParty(root), [`has packages or files of others, and no ${LIST}`]);
	});

	it('has nothing to say about the skills of this repository', () => {
		assert.deepEqual(checkThirdParty(resolve(import.meta.dirname, '..', 'skills', 'create-pr-artifacts')), []);
	});

	it('lets no command of the skill start a scan', () => {
		const skill = resolve(import.meta.dirname, '..', 'skills', 'create-pr-artifacts');
		const texts = ['SKILL.md', 'scripts/create-pr-artifacts.mjs', 'scripts/lib/browser/browser.mjs'].map((file) =>
			readFileSync(join(skill, file), 'utf8'),
		);

		for (const text of texts) {
			assert.doesNotMatch(text, /scan-packages|npm audit(?! )|audit signatures/);
		}
	});
});
