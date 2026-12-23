import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { shortSha } from './short-sha.mjs';

describe('shortSha', () => {
	it('keeps the seven characters that GitHub shows', () => {
		assert.equal(shortSha('0123456789abcdef'), '0123456');
	});
});
