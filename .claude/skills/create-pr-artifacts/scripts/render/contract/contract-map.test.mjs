import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeSilence, describeWork, renderMap, renderNotice, renderSearch } from './contract-map.mjs';

const entry = (notice, find, use) => ({ notice, find, use });

describe('describeWork', () => {
	it('counts the edits and the results that differ', () => {
		const counted = (...notices) => describeWork(notices.map((notice) => entry(notice)));

		assert.equal(
			counted('silent', 'run', 'build', 'result', 'safe'),
			'3 edits to look for in your code, 1 result that differs',
		);
		assert.equal(counted('build'), '1 edit to look for in your code');
		assert.equal(counted('result', 'result'), 'No edits in your code, 2 results that differ');
	});
});

describe('describeSilence', () => {
	it('says how many edits a caller has to find without help', () => {
		const said = (...notices) => describeSilence(notices.map((notice) => entry(notice)));

		assert.equal(
			said('silent', 'silent', 'build', 'result'),
			'2 of these 3 edits show no error when you miss them.',
		);
		assert.equal(said('silent', 'run'), '1 of these 2 edits shows no error when you miss it.');
		assert.equal(said('silent', 'result'), 'No error tells you when you miss it.');
		assert.equal(said('silent', 'silent'), 'No error tells you when you miss any of them.');
		assert.equal(said('build', 'result'), '');
	});
});

describe('renderNotice', () => {
	it('says it with a sign and words, and in the colour of what gets worse only when something stops working', () => {
		const written = ['silent', 'run', 'build', 'result'].map(renderNotice);

		assert.deepEqual(
			written.map((html) => /<span class="sign"[^>]*>(.)<\/span>([^<]+)</.exec(html).slice(1)),
			[
				['!', 'Stops working, no error'],
				['×', 'Fails when it runs'],
				['×', 'Build fails'],
				['≠', 'Same code, other result'],
			],
		);
		assert.deepEqual(
			written.map((html) => /chip--(\w+)/.exec(html)[1]),
			['worse', 'worse', 'worse', 'changed'],
		);
	});
});

describe('renderMap', () => {
	it('frames what belongs together, and opens each row to what there is to say about it', () => {
		const html = renderMap(
			[
				['Options of `load`', [entry('silent', 'maxAge', 'ttl'), entry('build', 'format')]],
				['<Card>', [entry('result', 'title')]],
			],
			({ find }, number) => `<p>${number}: ${find}</p>`,
		);
		const rows = [...html.matchAll(/<details class="change">(.*?)<\/details>/g)].map(([, row]) => row);

		assert.deepEqual(
			[...html.matchAll(/<h3>(.*?)<\/h3>/g)].map(([, where]) => where),
			['Options of <code translate="no">load</code>', '&lt;Card&gt;'],
		);
		assert.deepEqual(
			rows.map((row) => /<\/summary><div class="change-body"><p>(.*)<\/p><\/div>$/.exec(row)[1]),
			['1: maxAge', '2: format', '3: title'],
		);
		assert.match(
			rows[0],
			/<code class="old" [^>]*>maxAge<\/code>.* becomes <\/span><code class="new" [^>]*>ttl<\/code>/,
		);
		assert.match(rows[1], /<code class="old" [^>]*>format<\/code>.*leave it out/);
		assert.match(rows[2], /gives another result/);
	});
});

describe('renderSearch', () => {
	it('writes a command to select at once, and names what it leaves out', () => {
		const html = renderSearch([entry('silent', 'maxAge'), entry('build', 'format'), entry('build', 'mode')]);

		assert.match(html, /<code translate="no">git grep -nIiE -e &quot;max\[-_\]\?Age&quot;<\/code>/);
		assert.match(html, />format<\/code>, <code [^>]*>mode<\/code>, which this command leaves out\.</);
		assert.doesNotMatch(renderSearch([entry('silent', 'maxAge')]), /by hand/);
		assert.match(
			renderSearch([entry('build', 'mode')]),
			/^<div class="search"><p>Look in your code by hand for .*mode<\/code>\.<\/p>/,
		);
	});
});
