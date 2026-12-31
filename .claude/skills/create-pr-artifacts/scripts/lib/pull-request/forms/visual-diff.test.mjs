import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { STATE, problemsOf } from '../../../test-support/forms.mjs';

const problemsWith = (...states) => problemsOf({ 'visual-diff': { states } });

describe('the visual diff form', () => {
	it('takes three states, in either colour scheme, with a step for one size only', async () => {
		const steps = [{ ...STATE.steps[0], on: 'mobile' }];

		assert.deepEqual(await problemsWith(STATE, { ...STATE, colorScheme: 'dark' }, { ...STATE, steps }), []);
	});

	it('takes as many states as there are, and refuses none at all', async () => {
		assert.deepEqual(await problemsWith(...Array(8).fill(STATE)), []);
		assert.deepEqual(await problemsWith(), ['visual-diff.states: has 0 items, and at least 1 is needed']);
	});

	it('names each mistake of a state by its place', async () => {
		const state = { ...STATE, title: 'x'.repeat(91), colorScheme: 'blue', steps: [{ action: 'click' }] };

		assert.deepEqual(await problemsWith(STATE, state), [
			'visual-diff.states[1].title: is 91 characters, and the limit is 90',
			'visual-diff.states[1].colorScheme: must be light or dark',
			'visual-diff.states[1].steps[0].selector: needs text',
		]);
	});
});
