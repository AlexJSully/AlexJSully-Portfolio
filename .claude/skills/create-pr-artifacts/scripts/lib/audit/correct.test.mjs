import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countRounds, describeCut } from './correct.mjs';

describe('describeCut', () => {
	it('lets a statement be worded again once, and then says how to cut it down', () => {
		assert.equal(describeCut('architecture.summary', 1), null);
		assert.match(describeCut('architecture.summary', 2), /^Found wrong in 2 rounds, .*keep only the words/);
	});

	for (const [path, cut] of [
		['architecture.after', /out of this diagram/],
		['architecture.data.before', /out of this diagram/],
		['architecture.data.recorded.stages[1]', /leave out its `note`/],
		['terms[3]', /out of `terms`/],
		['architecture.after.nodes[2].why', /what its evidence shows/],
	]) {
		it(`says what to cut at ${path}`, () => assert.match(describeCut(path, 2), cut));
	}
});

describe('countRounds', () => {
	it('counts a path once in each round, and keeps the others', () => {
		assert.deepEqual(countRounds({ a: 1, b: 1 }, ['a', 'a', 'c']), { a: 2, b: 1, c: 1 });
		assert.deepEqual(countRounds(undefined, ['a']), { a: 1 });
	});
});
