import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GRAPH } from '../../../test-support/forms.mjs';
import { SHAPES } from '../shapes.mjs';
import { Checker } from './checker.mjs';
import { checkGraph } from './graph.mjs';

/** Returns the problems of the example diagram with some of it replaced. */
function problemsWith(changes, more) {
	const check = new Checker();

	checkGraph(check, { ...GRAPH, ...changes }, 'flow', more);

	return check.problems;
}

const [FIRST, SECOND] = GRAPH.nodes;
const [ARROW] = GRAPH.edges;

describe('checkGraph', () => {
	it('takes another field on a box or an arrow only where a form has it', () => {
		const nodes = [{ ...FIRST, why: 'x' }, SECOND];
		const edges = [{ ...ARROW, record: 'user' }];

		assert.deepEqual(problemsWith({ nodes, edges }, { node: ['why'], edge: ['record'] }), []);
		assert.deepEqual(problemsWith({ nodes, edges }), [
			'flow.nodes[0].why: is not a known field; the fields are id, label, detail, shape, kind, group',
			'flow.edges[0].record: is not a known field; the fields are from, to, label',
		]);
	});

	for (const [what, changes, expected] of [
		['two boxes with one id', { nodes: [FIRST, SECOND, FIRST] }, 'nodes[2].id: "a" is used twice'],
		[
			'an unknown kind',
			{ nodes: [{ ...FIRST, kind: 'moved' }, SECOND] },
			'nodes[0].kind: must be one of new, changed, context, removed',
		],
		[
			'a shape that no box has',
			{ nodes: [{ ...FIRST, shape: 'blob' }, SECOND] },
			`nodes[0].shape: must be one of ${Object.keys(SHAPES).join(', ')}`,
		],
		[
			'a box without a shape',
			{ nodes: [{ ...FIRST, shape: undefined }, SECOND] },
			`nodes[0].shape: must be one of ${Object.keys(SHAPES).join(', ')}`,
		],
		[
			'a box in a boundary that is not there',
			{ nodes: [{ ...FIRST, group: 'net' }, SECOND] },
			'nodes[0].group: "net" is not the id of a group',
		],
		[
			'an empty boundary, which is no boundary at all',
			{ nodes: [{ ...FIRST, group: '' }, SECOND] },
			'nodes[0].group: "" is not the id of a group',
		],
		['null in place of the boundaries', { groups: null }, 'groups: must be a list'],
		['a boundary around nothing', { groups: [{ id: 'net', label: 'Network' }] }, 'groups[0]: holds no box'],
		[
			'two boundaries with one id',
			{
				nodes: [{ ...FIRST, group: 'net' }, SECOND],
				groups: [
					{ id: 'net', label: 'Network' },
					{ id: 'net', label: 'Other' },
				],
			},
			'groups[1].id: "net" is used twice',
		],
		[
			'a label that is too long',
			{ nodes: [{ ...FIRST, label: 'x'.repeat(49) }, SECOND] },
			'nodes[0].label: is 49 characters, and the limit is 48',
		],
		['an arrow to nowhere', { edges: [{ ...ARROW, to: 'z' }] }, 'edges[0].to: "z" is not the id of a node'],
		['an arrow to its own box', { edges: [{ from: 'a', to: 'a' }] }, 'edges[0]: joins a node to itself'],
		[
			'words that are too long for an arrow',
			{ edges: [{ ...ARROW, label: 'x'.repeat(33) }] },
			'edges[0].label: is 33 characters, and the limit is 32',
		],
	]) {
		it(`refuses ${what}`, () => assert.deepEqual(problemsWith(changes), [`flow.${expected}`]));
	}

	it('takes a boundary around some of the boxes', () => {
		const nodes = [{ ...FIRST, group: 'net' }, SECOND];

		assert.deepEqual(problemsWith({ nodes, groups: [{ id: 'net', label: 'Network' }] }), []);
	});

	it('refuses a diagram without boxes, and one with too many', () => {
		const many = Array.from({ length: 13 }, (_, index) => ({ ...SECOND, id: String(index) }));

		assert.deepEqual(problemsWith({ nodes: [], edges: [] }), ['flow.nodes: has 0 items, and 1 to 12 are allowed']);
		assert.deepEqual(problemsWith({ nodes: many, edges: [] }), [
			'flow.nodes: has 13 items, and 1 to 12 are allowed',
		]);
	});
});
