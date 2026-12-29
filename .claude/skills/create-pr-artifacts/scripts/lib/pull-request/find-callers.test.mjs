import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { findCallers, findLeft, searchFor, spellingsOf } from './find-callers.mjs';

const root = mkdtempSync(join(tmpdir(), 'find-callers-'));

after(() => rmSync(root, { recursive: true, force: true }));

describe('spellingsOf', () => {
	it('matches the name as every language spells it, and no other name', () => {
		const matches = (name, text) => new RegExp(`^${spellingsOf(name)}$`, 'i').test(text);

		for (const text of ['noHTMLInMarkdown', 'NoHtmlInMarkdown', 'no_html_in_markdown', 'no-html-in-markdown']) {
			assert.ok(matches('noHTMLInMarkdown', text), text);
		}

		assert.ok(matches('custom_ids', 'customIds'));
		assert.equal(spellingsOf('customIDsGiven'), 'custom[-_]?IDs[-_]?Given');
		assert.ok(!matches('noHTMLInMarkdown', 'noHTML'));
		assert.ok(!matches('a.b', 'axb'));
	});
});

describe('searchFor', () => {
	it('writes one command for the names that can be told from a word, and names the others', () => {
		const { command, common } = searchFor(['hasPosition', 'format', '--no-color', 'hasPosition', '/users/{id}']);

		assert.equal(command, 'git grep -nIiE -e "has[-_]?Position|no[-_]?color"');
		assert.deepEqual(common, ['format', '/users/{id}']);
	});

	it('writes a slash as it is, which not every search takes with a sign before it', () =>
		assert.equal(searchFor(['/v1/guides']).command, 'git grep -nIiE -e "/v1/guides"'));

	it('writes none when every name is an ordinary word', () =>
		assert.deepEqual(searchFor(['load']), { command: null, common: ['load'] }));
});

describe('findCallers', () => {
	const patchOf = (...lines) => ['@@ -1,9 +1,9 @@', ...lines].join('\n');

	it('finds the code that the pull request had to change, with what took its place', () => {
		const files = [
			{ path: 'src/lib.ts', patch: patchOf('-export const hasPosition = 1;') },
			{ path: 'test/a_test.go', patch: patchOf('-if issue.HasPosition {', '+if issue.Line > 0 {', ' x') },
			{
				path: 'docs/api.md',
				patch: patchOf(
					'-| `hasPosition` | Whether it is known. |',
					'-The field hasPosition is true when both are known.',
					'-if (issue.hasPosition) print(issue.line)',
					'+if (issue.line > 0) print(issue.line)',
				),
			},
		];

		assert.deepEqual(findCallers(files, ['has_position', 'other']), [
			'- has_position, in docs/api.md: if (issue.hasPosition) print(issue.line)\n  now: if (issue.line > 0) print(issue.line)',
			'- has_position, in test/a_test.go: if issue.HasPosition {\n  now: if issue.Line > 0 {',
		]);
	});

	it('names a few uses, one of each language first, and says nothing of a line that only goes', () => {
		const uses = Array.from({ length: 5 }, (_, index) => `-readAll(${index})`);
		const files = [
			{ path: 'examples/a.py', patch: patchOf(...uses) },
			{ path: 'examples/b.rb', patch: patchOf('-read_all 9', '+zebra') },
			{ path: 'examples/none.py' },
		];

		assert.deepEqual(findCallers(files, ['readAll']), [
			'- readAll, in examples/a.py: readAll(0)',
			'- readAll, in examples/b.rb: read_all 9',
			'- readAll, in examples/a.py: readAll(1)',
		]);
	});
});

describe('findLeft', () => {
	/** Writes some files into a folder of their own. */
	const write = (folder, files) => {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(root, folder, path)), { recursive: true });
			writeFileSync(join(root, folder, path), text);
		}

		return join(root, folder);
	};

	it('finds the first line in each file that still has the name, but not in a document that tells the past', () => {
		const folder = write('some', {
			'src/a.ts': 'x\nhasPosition\nhasPosition\n',
			'src/b.ts': 'hasPositions\n',
			'src/history.ts': 'hasPosition\n',
			'.github/workflows/qa.yml': 'run: hasPosition\n',
			'CHANGELOG.md': 'hasPosition\n',
			'package-lock.json': 'hasPosition\n',
		});
		const { left, isComplete } = findLeft(folder, ['hasPosition', 'severityEnum', 'x']);

		assert.deepEqual(left.hasPosition.map(({ path, line }) => `${path}:${line}`).toSorted(), [
			'.github/workflows/qa.yml:1',
			'src/a.ts:2',
			'src/history.ts:1',
		]);
		assert.deepEqual([left.severityEnum, left.x, isComplete], [[], undefined, true]);
	});

	it('does not claim to have searched everything when a file was too large', () => {
		const folder = write('large', { 'data.json': `${' '.repeat(500_000)}hasPosition` });

		assert.deepEqual(findLeft(folder, ['hasPosition']), { left: { hasPosition: [] }, isComplete: false });
	});
});
