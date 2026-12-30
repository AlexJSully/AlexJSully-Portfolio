import assert from 'node:assert/strict';
import { it } from 'node:test';
import { code } from './code-span.mjs';

it('keeps a backtick in the text from ending the code', () => assert.equal(code('a `b`'), "`a 'b'`"));
