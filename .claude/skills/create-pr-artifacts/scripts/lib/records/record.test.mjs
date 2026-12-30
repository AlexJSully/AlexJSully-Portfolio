import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { PULL } from '../../test-support/pull-request.mjs';
import { isKept, keep, readKept, recordOf, sumOf } from './record.mjs';

let dir;

before(() => {
	dir = mkdtempSync(join(tmpdir(), 'record-'));
});

after(() => rmSync(dir, { recursive: true, force: true }));

describe('sumOf', () => {
	it('returns the SHA-256 of text and of bytes', () => {
		const known = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

		assert.deepEqual([sumOf('abc'), sumOf(Buffer.from('abc'))], [known, known]);
	});
});

describe('recordOf', () => {
	it('holds what a page takes from the run, and nothing else of it', () => {
		const run = {
			...PULL,
			dir: '/private/run',
			author: 'sam',
			files: [{ path: 'a.ts', status: 'added', additions: 1, deletions: 0, patch: '+x' }],
		};
		const { name, pr, form, measured } = recordOf('demo', run, { form: { title: 'x' }, measured: { steps: [] } });

		assert.deepEqual([name, form, measured], ['demo', { title: 'x' }, { steps: [] }]);
		assert.deepEqual(pr.files, [{ path: 'a.ts', status: 'added', additions: 1, deletions: 0 }]);
		assert.equal(pr.headSha, PULL.headSha);
		assert.ok(!('dir' in pr) && !('author' in pr));
	});
});

describe('keep', () => {
	it('gives back what was kept, with the same sum for the same value', () => {
		const value = { list: [1, 'two', null, true], inner: Object.assign(Object.create(null), { a: 0.5 }) };
		const sum = keep(dir, 'same', value);

		assert.equal(keep(dir, 'same', value), sum);
		assert.deepEqual(readKept(dir, 'same', sum), { list: [1, 'two', null, true], inner: { a: 0.5 } });
		assert.equal(isKept(dir, 'same', sum), true);
	});

	it('refuses what JSON would change without a word', () => {
		for (const value of [new Map([[1, 2]]), new Set([1]), Buffer.from('x'), new Date(), Number.NaN, Infinity]) {
			assert.throws(() => keep(dir, 'odd', { a: [value] }), /odd\.a\.0 cannot be kept in a record/);
		}
	});
});

describe('readKept', () => {
	it('refuses a file that was changed or removed since', () => {
		const sum = keep(dir, 'gone', { runs: 5 });

		appendFileSync(join(dir, 'records', 'gone.json'), ' ');
		assert.throws(() => readKept(dir, 'gone', sum), /gone\.json is not what build wrote\. Run build again/);
		assert.equal(isKept(dir, 'gone', sum), false);
		unlinkSync(join(dir, 'records', 'gone.json'));
		assert.throws(() => readKept(dir, 'gone', sum), /gone\.json is gone/);
		assert.equal(isKept(dir, 'gone', sum), false);
		assert.equal(isKept(dir, 'never'), false);
	});
});
