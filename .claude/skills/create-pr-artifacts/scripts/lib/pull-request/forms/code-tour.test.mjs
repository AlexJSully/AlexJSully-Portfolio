import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, GRAPH, STOP, problemsOf } from '../../../test-support/forms.mjs';

const TOUR = GOOD['code-tour'];
const [RISK] = TOUR.verify;

const problemsWith = (changes) => problemsOf({ 'code-tour': { ...TOUR, ...changes } });

describe('the code tour form', () => {
	it('needs no diagram and no risk, and takes a stop at removed code', async () => {
		const removed = { ...STOP, file: 'gone.ts', side: 'base', lines: [1, 1] };

		assert.deepEqual(await problemsWith({ flow: undefined, verify: [], stops: [removed] }), []);
	});

	for (const [what, changes, expected] of [
		[
			'another side',
			{ stops: [{ ...STOP, side: 'after' }] },
			'stops[0].side: must be head, or base for removed code',
		],
		[
			'removed code without its side',
			{ stops: [{ ...STOP, file: 'gone.ts' }] },
			'stops[0].file: gone.ts is not in the head commit; add "side": "base" for removed code',
		],
		[
			'a note that is too long',
			{ stops: [{ ...STOP, note: 'x'.repeat(601) }] },
			'stops[0].note: is 601 characters, and the limit is 600',
		],
		['no stops', { stops: [], verify: [] }, 'stops: has 0 items, and 1 to 10 are allowed'],
		[
			'a risk at a stop that is not there',
			{ verify: [{ ...RISK, stops: [2] }] },
			'verify[0].stops: 2 is not a stop; the first stop is 1',
		],
		[
			'a diagram with an arrow to nowhere',
			{ flow: { title: 'Flow', ...GRAPH, edges: [{ from: 'a', to: 'z' }] } },
			'flow.edges[0].to: "z" is not the id of a node',
		],
	]) {
		it(`refuses ${what}`, async () => {
			assert.deepEqual(await problemsWith(changes), [`code-tour.${expected}`]);
		});
	}
});
