import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeSilence, describeVerdict, impactOf, renderImpact, renderMap, renderSearch } from './contract-map.mjs';

const entry = (notice, find, use) => ({
	notice,
	find,
	use,
	...(notice === 'result' && { impact: 'behaviour' }),
	affects: 'Callers of `it`.',
	action: 'Rename it.',
	ifNothing: 'It fails.',
});

describe('impactOf', () => {
	it('is breaking wherever code has to change, and what the entry says for a result', () => {
		assert.equal(impactOf(entry('silent')), 'breaking');
		assert.equal(impactOf({ notice: 'result', impact: 'improvement' }), 'improvement');
	});
});

describe('describeVerdict', () => {
	const said = (...entries) => describeVerdict(entries);
	const result = (impact) => ({ notice: 'result', impact });

	it('says first whether callers break, and then how much they have to change', () => {
		assert.equal(
			said(...['silent', 'run', 'build', 'result', 'safe'].map((notice) => entry(notice))),
			'Breaking: 3 edits in your code, 1 result differs',
		);
		assert.equal(said(entry('build')), 'Breaking: 1 edit in your code');
		assert.equal(said(result('breaking')), 'Breaking: 1 result differs');
	});

	it('says that there is nothing to edit when nothing breaks', () => {
		assert.equal(said(result('behaviour')), 'Not breaking: 1 result differs, nothing to edit');
		assert.equal(
			said(result('improvement'), result('behaviour')),
			'Not breaking: 2 results differ, nothing to edit',
		);
		assert.equal(said(result('improvement')), 'An improvement, not breaking: 1 result differs, nothing to edit');
	});
});

describe('describeSilence', () => {
	it('says how many changes a caller has to find without help, a result that differs among them', () => {
		const said = (...notices) => describeSilence(notices.map((notice) => entry(notice)));

		assert.equal(said('silent', 'silent', 'build', 'result'), 'No error tells you about 3 of these 4 changes.');
		assert.equal(said('result'), 'No error tells you about this change.');
		assert.equal(said('silent', 'result'), 'No error tells you about any of these changes.');
		assert.equal(said('build', 'run'), '');
	});
});

describe('renderImpact', () => {
	const written = (one, isMixed) =>
		[...renderImpact(one, isMixed).matchAll(/chip--(\w+)"><span class="sign"[^>]*>(.)<\/span>([^<]+)/g)].map(
			([, ...parts]) => parts.join(' '),
		);
	const result = (impact) => ({ notice: 'result', impact });

	it('says with one tag how a caller notices a change', () => {
		assert.deepEqual(written(entry('silent'), false), ['worse ! Stops working, no error']);
		assert.deepEqual(written(entry('build'), false), ['worse × Build fails']);
		assert.deepEqual(written(result('behaviour'), false), ['changed ≠ Same code, other result']);
	});

	it('says as well which changes break callers, where others on the page do not', () => {
		assert.deepEqual(written(entry('build'), true), ['worse ! Breaking', 'worse × Build fails']);
		assert.deepEqual(written(result('breaking'), true), ['worse ! Breaking', 'changed ≠ Same code, other result']);
		assert.deepEqual(written(result('behaviour'), true), ['changed ≠ Other result']);
		assert.deepEqual(written(result('improvement'), true), ['better ✓ Improvement']);
	});
});

describe('renderMap', () => {
	const USES = [
		['Options of `load`', [entry('silent', 'maxAge', 'ttl'), entry('build', 'format')]],
		['<Card>', [entry('result', 'title')]],
	];
	const body = ({ find }, number) => `<p>${number}: ${find}</p>`;

	it('frames what belongs together, and says of each change who it is about and what to do', () => {
		const html = renderMap(USES, body);
		const rows = [...html.matchAll(/<article class="change">(.*?)<\/article>/g)].map(([, row]) => row);

		assert.deepEqual(
			[...html.matchAll(/<h3>(.*?)<\/h3>/g)].map(([, where]) => where),
			['Options of <code translate="no">load</code>', '&lt;Card&gt;'],
		);
		assert.deepEqual(
			rows.map((row) => /<div class="change-body">.*<p>(\d: \w+)<\/p><\/div>/.exec(row)[1]),
			['1: maxAge', '2: format', '3: title'],
		);
		assert.match(
			rows[0],
			/In your code today: <\/span><code class="old" [^>]*>maxAge<\/code>.* becomes <\/span><code class="new" [^>]*>ttl<\/code>/,
		);
		assert.match(rows[1], /<code class="old gone" [^>]*>format<\/code>.*leave it out/);
		assert.match(rows[2], /<code class="old" [^>]*>title<\/code>.*stays as it is/);
		assert.match(
			rows[0],
			/<dt>Who is affected<\/dt><dd>Callers of <code translate="no">it<\/code>\.<\/dd><dt>What to do<\/dt><dd>Rename it\.<\/dd><\/dl><details class="fold"><summary><span>Before and after<span class="sr"> of change 1<\/span><\/span><\/summary><div class="change-body"><p><strong>If you change nothing:<\/strong> It fails\.<\/p>/,
		);
	});

	it('opens what stands behind a change only where it is the only one', () => {
		assert.match(renderMap([['x', [entry('build', 'format')]]], body), /<details class="fold" open>/);
		assert.doesNotMatch(renderMap(USES, body), /<details class="fold" open>/);
	});

	it('calls a change breaking only where another one on the page is not', () => {
		assert.equal(renderMap(USES, body).match(/>Breaking</g).length, 2);
		assert.doesNotMatch(renderMap(USES.slice(0, 1), body), />Breaking</);
	});
});

describe('renderSearch', () => {
	it('writes a command in a field that the keyboard reaches, and names what it leaves out', () => {
		const html = renderSearch([entry('silent', 'maxAge'), entry('build', 'format'), entry('build', 'mode')]);

		assert.match(
			html,
			/<textarea readonly [^>]*aria-label="[^"]+"[^>]*>git grep -nIiE -e &quot;max\[-_\]\?Age&quot;</,
		);
		assert.match(html, />format<\/code>, <code [^>]*>mode<\/code>, which this command leaves out\.</);
		assert.doesNotMatch(renderSearch([entry('silent', 'maxAge')]), /by hand/);
		assert.match(renderSearch([entry('build', 'mode')]), /<p>Look in your code by hand for .*mode<\/code>\.<\/p>/);
	});
});
