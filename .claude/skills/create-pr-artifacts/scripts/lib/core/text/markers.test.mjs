import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { partsOf, withoutMarkers } from './markers.mjs';

describe('withoutMarkers', () => {
	it('takes the marks out of sentences, and leaves code as it is', () => {
		assert.equal(withoutMarkers('It waits.[^wait] `[^a-z]` stays.[^b][^c]'), 'It waits. `[^a-z]` stays.');
	});
});

describe('partsOf', () => {
	it('gives each mark every sentence back to the mark before it', () => {
		assert.deepEqual(partsOf('It fails. It waits.[^wait] Then it asks again.[^again][^why]'), [
			{ text: 'It fails. It waits.', ids: ['wait'] },
			{ text: 'Then it asks again.', ids: ['again', 'why'] },
		]);
	});

	it('returns what no mark follows as a part without a source', () => {
		assert.deepEqual(partsOf('It waits.[^wait] It stops.'), [
			{ text: 'It waits.', ids: ['wait'] },
			{ text: 'It stops.', ids: [] },
		]);
	});

	it('keeps a full stop that follows a mark with the sentence', () => {
		assert.deepEqual(partsOf('It waits[^wait].'), [{ text: 'It waits.', ids: ['wait'] }]);
	});

	it('reads no mark in code', () => {
		assert.deepEqual(partsOf('It takes `[^a]` as it is.[^b]'), [{ text: 'It takes `[^a]` as it is.', ids: ['b'] }]);
	});

	it('reads a name with capital letters', () => {
		assert.deepEqual(partsOf('It waits.[^firstWait]'), [{ text: 'It waits.', ids: ['firstWait'] }]);
	});

	it('returns nothing for an empty text', () => {
		assert.deepEqual(partsOf(''), []);
	});
});
