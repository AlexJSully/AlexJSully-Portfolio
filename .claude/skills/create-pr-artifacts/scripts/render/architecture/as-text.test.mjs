import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drawBeforeAndAfter } from '../diagram/diagram.mjs';
import { renderPartsAsText, renderSidesAsText } from './as-text.mjs';

const box = (id, more) => ({ id, label: id.toUpperCase(), shape: 'process', kind: 'context', ...more });
const BEFORE = {
	nodes: [box('a'), box('b', { kind: 'changed', detail: 'Refuses it.' }), box('c')],
	edges: [
		{ from: 'a', to: 'b', label: 'asks' },
		{ from: 'b', to: 'c', change: 'removed' },
	],
};
const AFTER = {
	nodes: [box('a'), box('b', { kind: 'changed', detail: 'Takes it.' }), box('c')],
	edges: [{ from: 'a', to: 'b', label: 'asks' }],
};
const WALK = [{ title: 'Ask', from: 'a', to: 'b', before: 'It says no.', after: 'It says yes.' }];

describe('renderPartsAsText', () => {
	const html = renderPartsAsText({ before: BEFORE, after: AFTER }, WALK, drawBeforeAndAfter(BEFORE, AFTER));
	const [steps, before, after, same] = html.split(/<h3>(?:Before|After|The same before and after)<\/h3>/);

	it('tells each step first', () => assert.match(steps, /Step 1 of 1[\s\S]*It says no\.[\s\S]*It says yes\./));

	it('lists on each side only what the other one has not', () => {
		assert.match(before, /<strong>B<\/strong> \(process\): Refuses it\.[\s\S]*B → C \(removed by this PR\)/);
		assert.match(after, /<strong>B<\/strong> \(process, changed by this PR\): Takes it\./);
		assert.ok(![before, after].some((side) => /<strong>[AC]<|A → B/.test(side)));
	});

	it('lists once what stays', () => assert.match(same, /<strong>A<[\s\S]*<strong>C<[\s\S]*A → B: asks/));

	it('says so where a side has nothing of its own', () => {
		const only = { ...AFTER, nodes: [...AFTER.nodes.slice(0, 1)], edges: [] };

		assert.match(
			renderPartsAsText({ before: only, after: AFTER }, [], drawBeforeAndAfter(only, AFTER)),
			/<h3>Before<\/h3><p>Nothing that is not on the other side as well\.<\/p>/,
		);
	});
});

describe('renderSidesAsText', () => {
	it('lists all of both sides', () => {
		const [, before, after] = renderSidesAsText({ before: BEFORE, after: AFTER }).split(
			/<h3>(?:Before|After)<\/h3>/,
		);

		assert.equal(before.match(/<li>/g).length, 5);
		assert.equal(after.match(/<li>/g).length, 4);
	});
});
