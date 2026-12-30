import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, GRAPH, problemsOf } from '../../../test-support/forms.mjs';

const [TERM] = GOOD.terms;
const NODES = GRAPH.nodes.map(({ kind: _kind, ...node }) => node);
const DIAGRAM = {
	title: 'How text becomes data',
	nodes: [{ ...NODES[0], sample: ['a=1'] }, NODES[1]],
	edges: GRAPH.edges,
	steps: [
		{ text: 'It reads a line.', boxes: ['a'] },
		{ text: 'It stores what the line means.', boxes: ['a', 'b', 'a'] },
	],
};
const problemsWith = (...changes) => problemsOf({ terms: changes.map((change) => ({ ...TERM, ...change })) });

describe('the terms', () => {
	it('may be left out, and may rest on the project', async () => {
		assert.deepEqual(await problemsOf({ terms: undefined }), []);
		assert.deepEqual(
			await problemsWith({ technical: 'It calls `two`.[^menu]', example: '`two`[^menu]', madeUp: undefined }),
			[],
		);
	});

	for (const [what, change, expected] of [
		['no simple words', { simple: '' }, 'simple: needs text'],
		['no definition', { technical: undefined }, 'technical: needs text'],
		[
			'a definition that names no source',
			{ technical: 'A program that turns text into data.' },
			'technical: ends without a source. Name one in `sources`, and put its mark, such as [^retry], after the sentence that it proves',
		],
		['no example', { example: undefined }, 'example: needs text'],
		[
			'simple words that need another term',
			{ simple: 'It reads a commit.' },
			'simple: uses "commit", which the glossary explains itself; say it without that term',
		],
		[
			'code in the simple words',
			{ simple: 'It reads `a`.' },
			'simple: holds code, which somebody who writes none cannot read',
		],
		[
			'an example that neither names a source nor says that it is invented',
			{ madeUp: undefined },
			'example: has no source: name one after each sentence, or say that it is invented with "madeUp":true',
		],
		[
			'an example from the project that is called invented',
			{ example: '`two`[^menu]' },
			'madeUp: is for an invented example, and this one names a source',
		],
		['a term that the pages explain by themselves', { term: 'median' }, 'term: "median" is explained twice'],
	]) {
		it(`refuse ${what}`, async () => {
			assert.deepEqual(await problemsWith(change), [`terms[0].${expected}`]);
		});
	}

	it('report other forms that are no list of texts, beside a term that uses one', async () => {
		const problems = await problemsOf({
			terms: [
				{ ...TERM, also: null },
				{ ...TERM, term: 'reader', simple: 'It uses a parser.', also: [null, ''] },
			],
		});

		assert.ok(
			problems.some((problem) => problem.startsWith('terms[0].also: ')),
			problems.join('\n'),
		);
		assert.ok(
			problems.some((problem) => problem.startsWith('terms[1].also[0]: ')),
			problems.join('\n'),
		);
		assert.ok(
			problems.some((problem) => problem.startsWith('terms[1].simple: uses "parser"')),
			problems.join('\n'),
		);
	});

	it('may draw an idea, with steps that go through its boxes', async () => {
		assert.deepEqual(await problemsWith({ diagram: DIAGRAM }), []);
	});

	for (const [what, change, expected] of [
		['one step', { steps: DIAGRAM.steps.slice(1) }, /^terms\[0\]\.diagram\.steps: /],
		[
			'a step through a box that is not there',
			{ steps: [DIAGRAM.steps[0], { text: 'It ends.', boxes: ['zip'] }] },
			/^terms\[0\]\.diagram\.steps\[1\]\.boxes: "zip" is not the id of a node$/,
		],
		['no title', { title: '' }, /^terms\[0\]\.diagram\.title: needs text$/],
		[
			'a box that says it is changed, as only a box of the project can',
			{ nodes: GRAPH.nodes },
			/^terms\[0\]\.diagram\.nodes\[0\]\.kind: is not a known field/,
		],
		[
			'data that does not fit in its box',
			{ nodes: [{ ...NODES[0], sample: ['x'.repeat(37)] }, NODES[1]] },
			/^terms\[0\]\.diagram\.nodes\[0\]\.sample\[0\]: is 37 characters/,
		],
	]) {
		it(`refuse a drawing with ${what}`, async () => {
			const [first] = await problemsWith({ diagram: { ...DIAGRAM, ...change } });

			assert.match(first, expected);
		});
	}
});
