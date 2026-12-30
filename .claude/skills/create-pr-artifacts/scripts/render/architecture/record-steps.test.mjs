import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stagesOf } from '../../lib/pull-request/forms/recorded.mjs';
import { followPrinted } from '../../test-support/flow.mjs';
import { ORDERS, ORDER_FLOW } from '../../test-support/orders.mjs';
import { COMMITS, renderStrip, sayWay } from './record-steps.mjs';

const STAGES = stagesOf(ORDER_FLOW);
const [GOOD, BAD] = ORDERS.map(({ text }) => JSON.parse(text));

/** Returns the second order, or the last record, after the commits print what is given at their check. */
const lastOf = (head, base) =>
	followPrinted(ORDER_FLOW, {
		head: { accepted: head },
		...(base ? { base: { accepted: base } } : {}),
	}).at(-1);

describe('sayWay', () => {
	for (const [said, head, base] of [
		['got through before and after', { out: [GOOD, BAD] }],
		['got through before, refused after', { out: [GOOD], refused: { b2: 'x' } }],
		['got through before, left out after', { out: [GOOD] }],
		['got through before, altered after', { out: [GOOD, { ...BAD, total: 1 }] }],
		['refused before and after', { out: [GOOD], refused: { b2: 'x' } }, { out: [GOOD], refused: { b2: 'x' } }],
		[
			'altered before and after, but not in the same way',
			{ out: [GOOD, { ...BAD, total: 1 }] },
			{ out: [GOOD, { ...BAD, total: 2 }] },
		],
		['not there before, made by the code after', { out: [GOOD, BAD, { id: 'n1' }] }],
	]) {
		it(`says "${said}"`, () => assert.equal(sayWay(lastOf(head, base), STAGES), said));
	}
});

describe('renderStrip', () => {
	it('draws one sign for each stage of a commit, and leaves them to the words for a screen reader', () => {
		const record = lastOf({ out: [GOOD], refused: { b2: 'x' } });
		const [before, after] = COMMITS.map((commit) => renderStrip(record, STAGES, commit));

		assert.deepEqual(
			[...before.matchAll(/sign--(\w+)/g)].map(([, is]) => is),
			['passed', 'passed'],
		);
		assert.deepEqual(
			[...after.matchAll(/sign--(\w+)/g)].map(([, is]) => is),
			['passed', 'refused'],
		);
		assert.match(after, /^<span class="strip" aria-hidden="true">after/);
	});
});
