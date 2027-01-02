import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { listProblems } from './list-problems.mjs';

describe('listProblems', () => {
	it('says a mistake once, with every place that has it, in the order of the file', () => {
		assert.equal(
			listProblems(['a.why: ends without a source', 'b[0]: must be a list', 'c.why: ends without a source']),
			'- a.why, c.why: ends without a source\n- b[0]: must be a list',
		);
	});

	it('keeps a problem that names no place, and a message that holds a colon', () => {
		assert.equal(
			listProblems(['the file must hold one JSON object', 'a: is wrong: use b']),
			'- the file must hold one JSON object\n- a: is wrong: use b',
		);
	});
});
