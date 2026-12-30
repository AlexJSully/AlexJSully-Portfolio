import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { layOutJson } from './compact-json.mjs';

describe('layOutJson', () => {
	it('gives each field a line, and keeps what is short on one', () => {
		const text = '{"id":"a","tags":["x","y"],"from":{"city":"Ottawa"},"none":{},"empty":[]}';

		assert.deepEqual(layOutJson(text, 40), [
			'{',
			'  "id": "a",',
			'  "tags": ["x", "y"],',
			'  "from": { "city": "Ottawa" },',
			'  "none": {},',
			'  "empty": []',
			'}',
		]);
	});

	it('breaks what does not fit in a line, and goes on with what is inside', () => {
		assert.deepEqual(layOutJson('{"list":[{"a":1},{"b":[1,2]}]}', 18), [
			'{',
			'  "list": [',
			'    { "a": 1 },',
			'    {',
			'      "b": [1, 2]',
			'    }',
			'  ]',
			'}',
		]);
	});

	it('leaves each value as it is written', () => {
		const text = '{ "price": 1.50, "big": 12345678901234567890, "said": "a, \\"b\\": {c}\\u00e9", "is": true }';

		assert.deepEqual(layOutJson(text, 90).slice(1, -1), [
			'  "price": 1.50,',
			'  "big": 12345678901234567890,',
			'  "said": "a, \\"b\\": {c}\\u00e9",',
			'  "is": true',
		]);
	});

	it('takes any value, and says which text is no JSON', () => {
		assert.deepEqual(layOutJson(' 7 ', 90), ['7']);
		assert.deepEqual(layOutJson('[]', 90), ['[]']);
		assert.deepEqual(layOutJson('[1, 2]', 90), ['[', '  1,', '  2', ']']);
		assert.equal(layOutJson('id: a', 90), null);
	});
});
