import assert from 'node:assert/strict';
import { it } from 'node:test';
import { code, withoutBackticks } from './code-span.mjs';

it('keeps a backtick in the text from ending the code', () => assert.equal(code('a `b`'), "`a 'b'`"));

it('takes the marks of code out of a text', () =>
	assert.equal(withoutBackticks('Calls `fetch` now'), 'Calls fetch now'));
