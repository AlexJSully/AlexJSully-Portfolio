import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LINES_STYLE, compareWords, renderAround, renderBeside, renderEdit } from './marked-lines.mjs';

/** Returns each line of an edit with its sign, and with the words that differ in brackets. */
const linesOf = (html) =>
	[...html.matchAll(/data-sign="(.)">(.*?)<\/div>/g)].map(
		([, sign, text]) =>
			sign +
			text
				.replace(/<span class="sr">.*?<\/span>/, '')
				.replace(/<mark>/g, '[')
				.replace(/<\/mark>/g, ']'),
	);

describe('compareWords', () => {
	it('marks the words that differ, and no others', () => {
		const marked = (parts) => parts.filter(({ isChanged }) => isChanged).map(({ text }) => text);
		const { before, after } = compareWords('load(path: string, depth?: number)', 'load(path: URL)');

		assert.deepEqual([marked(before), marked(after)], [['string, depth?: number'], ['URL']]);
		assert.equal(before.map(({ text }) => text).join(''), 'load(path: string, depth?: number)');
	});
});

describe('compareWords, with characters beyond the usual ones', () => {
	it('keeps an emoji whole', () => {
		const { after } = compareWords('Saved 😀', 'Saved 😁');

		assert.deepEqual(after, [
			{ text: 'Saved ', isChanged: false },
			{ text: '😁', isChanged: true },
		]);
	});
});

describe('renderEdit', () => {
	it('shows one line that changes, with a mark on what differs', () =>
		assert.deepEqual(linesOf(renderEdit("load('a')", "read('a')")), [
			'−[load](&#39;a&#39;)',
			'+[read](&#39;a&#39;)',
		]));

	it('shows lines that stay once, around the ones that change', () =>
		assert.deepEqual(linesOf(renderEdit('{\n  "noHtml": true\n}', '{\n  "noHTML": true\n}')), [
			' {',
			'−  &quot;[noHtml]&quot;: true',
			'+  &quot;[noHTML]&quot;: true',
			' }',
		]));

	it('marks words over several lines, and nothing where the lines share no word', () => {
		assert.deepEqual(linesOf(renderEdit('print(a, b)', 'print(a,\n  c)')), [
			'−print(a, [b])',
			'+print(a,',
			'+  [c])',
		]);
		assert.deepEqual(linesOf(renderEdit('old()', 'await fresh')), ['−old()', '+await fresh']);
	});

	it('marks no word where most of them differ, which the signs of the lines say already', () =>
		assert.deepEqual(linesOf(renderEdit('return a + b', 'return load(path, depth, limit)')), [
			'−return a + b',
			'+return load(path, depth, limit)',
		]));

	it('marks a word by the colour behind it alone, with no line under it and no other weight', () => {
		const [rule] = /[^{}]*mark\{[^}]*\}/.exec(LINES_STYLE);

		assert.doesNotMatch(LINES_STYLE, /text-decoration|underline/);
		assert.doesNotMatch(rule, /font-weight/);
		assert.match(LINES_STYLE, /\.was mark\{background:var\(--removed-mark\)\}/);
		assert.match(LINES_STYLE, /\.now mark\{background:var\(--new-mark\)\}/);
	});

	it('shows what only goes, what only comes, and what stays the same', () => {
		assert.deepEqual(linesOf(renderEdit('a <b>', '')), ['−a &lt;b&gt;']);
		assert.deepEqual(linesOf(renderEdit(undefined, 'a')), ['+a']);
		assert.deepEqual(linesOf(renderEdit('a', 'a')), [' a']);
	});
});

describe('renderBeside', () => {
	it('marks what differs in the block of its own side, and shows what is the same in both', () => {
		const { before, after } = renderBeside('A1 total 10\nA2 total 30', 'A1 total 15\nA2 total 30');

		assert.deepEqual(linesOf(before), ['−A1 total [10]', ' A2 total 30']);
		assert.deepEqual(linesOf(after), ['+A1 total [15]', ' A2 total 30']);
	});

	it('says of both sides which case they are of', () => {
		const { before, after } = renderBeside('a', 'b', { name: 'An empty cart' });

		assert.match(before, /aria-label="Before: An empty cart"/);
		assert.match(after, /aria-label="After: An empty cart"/);
	});

	it('leaves the side empty that has no lines', () => assert.deepEqual(linesOf(renderBeside('', 'x').before), []));
});

describe('renderAround', () => {
	const around = (text, words) => linesOf(renderAround(text, words, { name: 'What goes in' }));

	it('marks the words in the line that holds them, and leaves the other lines as they are', () =>
		assert.deepEqual(around('{\n  "a": "<1>",\n  "b": 2\n}\n', '"<1>"'), [
			' {',
			'›  &quot;a&quot;: [&quot;&lt;1&gt;&quot;],',
			'   &quot;b&quot;: 2',
			' }',
		]));

	it('shows a long text around those words, and says how much of it is left out', () => {
		const text = Array.from({ length: 100 }, (_, index) => `line ${index + 1};`).join('\n');
		const middle = around(text, 'line 50;');

		assert.deepEqual([middle.length, middle[0], middle.at(-1)], [26, ' … 41 lines above', ' … 35 lines below']);
		assert.ok(middle.includes('›[line 50;]'));
		assert.equal(around(text, 'line 1;')[0], '›[line 1;]');
		assert.equal(around(text, 'line 100;').at(-1), '›[line 100;]');
	});
});
