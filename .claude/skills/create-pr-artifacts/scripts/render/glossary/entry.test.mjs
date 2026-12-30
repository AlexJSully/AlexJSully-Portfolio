import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL, SOURCES } from '../../test-support/pull-request.mjs';
import { idOf, renderEntry } from './entry.mjs';

const LIFT = {
	term: 'Idempotent <call>',
	also: ['idempotency'],
	simple: 'Pressing a lift button five times calls the lift once.',
	technical: 'A call that can be sent again.[^retry] [^docs] It changes nothing.[^retry]',
	example: '`PUT /orders/42` sent twice.',
	madeUp: true,
};
const render = (changes = {}, isShown = true) => renderEntry(PULL, { ...LIFT, ...changes }, SOURCES, isShown);
const headingsOf = (html) => [...html.matchAll(/<h4>(.*?)<\/h4>/g)].map(([, name]) => name.replace(/<[^>]*>/g, ''));

describe('idOf', () => {
	it('is a name that an address can hold, in any script', () => {
		assert.equal(idOf({ term: 'Merge base' }), 'term-merge-base');
		assert.equal(idOf({ term: 'Größe (px)' }), 'term-gr_f6__df_e-_28_px_29_');
	});

	it('is another one for each term, one that differs only in a sign included', () => {
		const ids = ['C', 'C++', 'C#', 'C-', 'C _'].map((term) => idOf({ term }));

		assert.equal(new Set(ids).size, ids.length);
	});
});

describe('renderEntry', () => {
	it('starts with the simple words, and ends with where a reader can go on', () => {
		const html = render();

		assert.deepEqual(headingsOf(html), [
			'In simple words',
			'Technical definition',
			'Example✎Made-up data',
			'Read more',
		]);
		assert.match(html, /<h3 id="[^"]+">Idempotent &lt;call&gt;<\/h3><p class="muted">Also: idempotency<\/p>/);
	});

	it('links each source of the definition once, with the warning of one outside the repository', () => {
		const [, reads] = render().split('<h4>Read more</h4>');

		assert.equal(reads.match(/<li>/g).length, 2);
		assert.match(reads, /href="https:\/\/github\.com\/octo\/app\/blob\/[^"]*"[^>]*>src\/retry\.ts, line 12<\/a>/);
		assert.match(
			reads,
			/href="https:\/\/docs\.example\.com\/retry"[^>]* data-outside>Example documentation<small class="outside">external<\/small>/,
		);
	});

	it('lists no source without an address, and no empty list', () => {
		assert.deepEqual(
			headingsOf(render({ technical: 'It changes nothing.[^none]' })).at(-1),
			'Example✎Made-up data',
		);
	});

	it('marks an example as made up only when it is, and draws nothing without a drawing', () => {
		const html = render({ example: 'See the limit.[^retry]', madeUp: false });

		assert.doesNotMatch(html, /Made-up data|class="idea"/);
	});

	it('puts the drawing between the simple words and the definition', () => {
		const diagram = {
			title: 'One lift',
			nodes: [
				{ id: 'a', label: 'Button', shape: 'process' },
				{ id: 'b', label: 'Lift', shape: 'process' },
			],
			edges: [{ from: 'a', to: 'b' }],
			steps: [
				{ text: 'Press.', boxes: ['a'] },
				{ text: 'It comes.', boxes: ['b'] },
			],
		};

		assert.deepEqual(headingsOf(render({ diagram })).slice(0, 3), [
			'In simple words',
			'One lift',
			'Technical definition',
		]);
	});

	it('is hidden until the glossary goes to it', () => {
		assert.match(render({}, false), /^<article [^>]* hidden>/);
		assert.doesNotMatch(render(), /^<article [^>]* hidden>/);
	});
});
