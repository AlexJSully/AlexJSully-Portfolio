import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, problemsOf } from '../../../test-support/forms.mjs';
import { network } from './network.mjs';

describe('the network form', () => {
	it('takes up to three situations', async () => {
		const [item] = GOOD.network.cases;
		const problemsWith = (count) =>
			problemsOf({ network: { ...GOOD.network, cases: Array.from({ length: count }, () => item) } });

		assert.deepEqual(await problemsWith(3), []);
		assert.match((await problemsWith(4)).join(), /network\.cases: has 4 items/);
		assert.match((await problemsWith(0)).join(), /network\.cases: has 0 items/);
	});

	it('names each behaviour that its situations show', () => {
		assert.deepEqual(network.covers({ cases: [{ covers: ['a'] }, { control: 'x' }, { covers: ['b'] }] }), [
			'a',
			'b',
		]);
	});

	it('refuses two texts for one added file', async () => {
		const files = [{ path: 'demo/run.mjs', text: 'other' }];

		assert.match(
			(await problemsOf({ network: { ...GOOD.network, files } })).join(),
			/files\[0\]: "demo\/run\.mjs" is also in another artifact, with another text/,
		);
	});
});
