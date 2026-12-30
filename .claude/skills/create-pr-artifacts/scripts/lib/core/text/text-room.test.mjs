import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { roomOf } from './text-room.mjs';

describe('roomOf', () => {
	it('counts a Chinese, Japanese or Korean character and an emoji as two', () => {
		for (const text of ['設定', 'かな', 'カナ', '설정', '（）', '😀🎉']) {
			assert.equal(roomOf(text), 4, text);
			assert.equal(roomOf(text, { isMonospace: true }), 4, text);
		}
	});

	it('counts capitals as wider, but not in a font whose letters all have the same width', () => {
		assert.equal(roomOf('name_1'), 6);
		assert.equal(roomOf('NAME'), 1.25 * 3 + 1.7);
		assert.equal(roomOf('NAME', { isMonospace: true }), 4);
	});
});
