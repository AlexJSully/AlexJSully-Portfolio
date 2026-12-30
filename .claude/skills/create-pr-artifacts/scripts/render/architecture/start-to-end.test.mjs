import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderStartToEnd } from './start-to-end.mjs';

const ENDS = { start: 'in', end: 'out' };
const box = (id, before, after = before) => ({
	id,
	faces: [before, after].map((sample) => sample && { id, label: id.toUpperCase(), sample }),
});
const stripOf = (input, before, after) => renderStartToEnd([box('in', input), box('out', before, after)], ENDS);

describe('renderStartToEnd', () => {
	it('shows one input, and what comes out before and after with what differs', () => {
		const html = stripOf(['guide.json'], ['read: 1'], ['read: 1', 'left out: 1']);

		assert.equal(html.match(/What goes in/g).length, 1);
		assert.match(html, /What came out before <span>OUT<\/span>[\s\S]*What comes out after/);
		assert.match(html, /<span class="added">\+ <b>left out<\/b>|<span class="added">\+ left out: 1/);
	});

	it('shows both inputs when the change alters what goes in, and nothing for a result that is new', () => {
		const changed = [box('in', ['a'], ['b']), box('out', null, ['c'])];
		const html = renderStartToEnd(changed, ENDS);

		assert.match(html, /What went in before[\s\S]*What goes in after/);
		assert.match(html, /What came out before <span>OUT<\/span><\/h3><p class="muted">Nothing\.<\/p>/);
	});

	it('is empty for a flow without ends, and for an end without data', () => {
		assert.equal(renderStartToEnd([box('in', ['a']), box('out', ['b'])], undefined), '');
		assert.equal(renderStartToEnd([box('in', ['a']), box('out', undefined)], ENDS), '');
	});

	it('draws rows as a table, with a mark on the row that differs', () => {
		const html = stripOf(
			['id,name', '1,Sam', '2,Jo'],
			['id | name', '1 | Sam'],
			['id | name', '1 | Sam', '2 | Jo'],
		);

		assert.equal(html.match(/<table>/g).length, 3);
		assert.match(html, /<th>id<\/th><th>name<\/th>/);
		assert.match(html, /<tr class="added"><td class="sign">\+<\/td><td>2<\/td><td>Jo<\/td>/);
	});

	it('sets off the names of values and the first line of a request, and escapes what it shows', () => {
		const html = stripOf(['POST /orders', '{', '  "name": "<b>Sam</b>"', '}'], ['200 OK'], ['400 Bad Request']);

		assert.match(html, /<b>POST \/orders<\/b>/);
		assert.match(html, / {2}<b>&quot;name&quot;<\/b>: &quot;&lt;b&gt;Sam/);
		assert.match(html, /<b>400 Bad Request<\/b>/);
	});

	it('takes neither a grouped number nor an "or" of code apart', () => {
		for (const lines of [
			['1,234', '5,678'],
			['a || b', 'c || d'],
		]) {
			assert.ok(!stripOf(lines, ['x'], ['y']).includes('<table>'), lines[0]);
		}

		assert.match(stripOf(['id,name', '1,234'], ['x'], ['y']), /<td>1<\/td><td>234<\/td>/);
		assert.match(stripOf(['id | n', '1 | 1,234'], ['x'], ['y']), /<td>1<\/td><td>1,234<\/td>/);
	});

	it('leaves any other text as it is', () => {
		const html = stripOf(['Read a, then b', 'Skip c, then d'], ['x(a,b)', 'y(c,d)']);

		assert.ok(!/<table>|<b>/.test(html));
	});
});
