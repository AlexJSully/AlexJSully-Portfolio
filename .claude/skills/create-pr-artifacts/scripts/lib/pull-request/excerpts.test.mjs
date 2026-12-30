import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FAKE_SECRET, fakePrivateKey } from '../../test-support/fake-secret.mjs';
import { MAX_EXCERPT_LINES, changedFileAt, changedLines, excerptOf, lineCount } from './excerpts.mjs';

describe('changedLines', () => {
	it('numbers added lines by the head and removed lines by the base, across hunks', () => {
		const patch = [
			'@@ -1,3 +1,4 @@',
			' a',
			'-b',
			'+B',
			'+c',
			' d',
			'@@ -20 +21,2 @@ function x()',
			' e',
			'+f',
			'\\ No newline at end of file',
		].join('\n');
		const { base, head } = changedLines(patch);

		assert.deepEqual([...base], [2]);
		assert.deepEqual([...head], [2, 3, 22]);
	});
});

describe('changedFileAt', () => {
	it('finds a moved file by its old path before the change, and by its new one after it', () => {
		const moved = { path: 'src/a.ts', previousPath: 'a.ts' };
		const files = [{ path: 'b.ts' }, moved];

		assert.deepEqual(
			[
				changedFileAt(files, 'base', 'a.ts'),
				changedFileAt(files, 'head', 'src/a.ts'),
				changedFileAt(files, 'base', 'b.ts'),
			],
			[moved, moved, files[0]],
		);
		assert.equal(changedFileAt(files, 'head', 'a.ts'), undefined);
		assert.equal(changedFileAt(files, 'base', 'src/a.ts'), undefined);
	});
});

describe('excerptOf', () => {
	it('cuts the range and marks what changed', () => {
		assert.deepEqual(excerptOf('a\nb  \nc\n', [2, 3], new Set([3])), {
			rows: [
				{ number: 2, text: 'b', changed: false },
				{ number: 3, text: 'c', changed: true },
			],
			hidden: 0,
		});
	});

	it('replaces a secret in the code', () => {
		const { rows } = excerptOf(`password = "${FAKE_SECRET}"`, [1, 1], new Set());

		assert.equal(rows[0].text, 'password = "[REDACTED]"');
	});

	it('replaces the middle of a private key, and keeps the numbers of the lines after it', () => {
		const { rows } = excerptOf([...fakePrivateKey(), 'after'].join('\n'), [3, 5], new Set([5]));

		assert.deepEqual(
			rows.map(({ number, text }) => [number, text]),
			[
				[3, '[REDACTED]'],
				[4, '[REDACTED]'],
				[5, 'after'],
			],
		);
	});

	it('says how many lines it leaves out of a long range', () => {
		const { rows, hidden } = excerptOf('x\n'.repeat(100), [1, 60], new Set());

		assert.equal(rows.length, MAX_EXCERPT_LINES);
		assert.equal(hidden, 60 - MAX_EXCERPT_LINES);
	});
});

describe('lineCount', () => {
	it('does not count the end of the last line as a line', () => {
		assert.equal(lineCount('a\nb\n'), 2);
		assert.equal(lineCount('a\nb'), 2);
	});
});
