import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeRequests, renderRequests } from './requests.mjs';

const REQUESTS = [
	{ phase: 'loading', type: 'script', name: '/old.js', base: 1, head: 0 },
	{ phase: 'using', type: 'fetch', name: '/rates?<b>', base: 1, head: 4 },
];

describe('describeRequests', () => {
	it('names what changed most first, and counts what it leaves out', () => {
		const many = Array.from({ length: 9 }, (_, index) => ({ ...REQUESTS[0], name: `/${index}.js` }));

		assert.deepEqual(describeRequests(REQUESTS), [
			'using the page: fetch /rates?<b>, 1 before and 4 after',
			'loading: script /old.js, 1 before and 0 after',
		]);
		assert.equal(describeRequests(many).at(-1), '1 more request');
	});
});

describe('renderRequests', () => {
	it('lists each by type and file, says what happened to it, and escapes its name', () => {
		const html = renderRequests(REQUESTS);

		assert.match(html, /\/rates\?&lt;b&gt;<\/code><\/th><td>fetch<\/td><td>Using the page<\/td>.*more often/);
		assert.match(html, /\/old\.js<\/code><\/th><td>script<\/td><td>Loading<\/td>.*>1<.*>0<.*removed/);
	});

	it('renders nothing when both commits make the same requests', () => {
		assert.equal(renderRequests([]), '');
		assert.equal(renderRequests(), '');
	});
});
