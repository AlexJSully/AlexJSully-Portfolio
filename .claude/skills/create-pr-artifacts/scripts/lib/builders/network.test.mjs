import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startExample } from '../../test-support/example-site.mjs';
import { SERVICE } from '../../test-support/forms.mjs';
import { buildNetwork } from './network.mjs';

const program = (tries) => `(async () => {
	for (let turn = 0; turn < ${tries} && !process.argv[2]; turn += 1) {
		if ((await fetch(process.env.RATES_URL + '/rates')).ok) return console.log('rate found');
	}
	console.log('no rate');
})();`;

describe('buildNetwork', () => {
	let example;

	before(async () => {
		example = await startExample();
		writeFileSync(join(example.live.run.dir, 'base', 'a.cjs'), program(1));
		writeFileSync(join(example.live.run.dir, 'head', 'a.cjs'), program(3));
	});
	after(() => example.stop());

	const command = 'node a.cjs';
	const answersAtOnce = { answers: [{ service: 'Rates', call: 'GET /rates', body: {} }] };
	const make = (cases) =>
		buildNetwork({ ...example.live, mayContinue: () => false }, { summary: 'x', services: [SERVICE], cases });

	it('draws what differs, keeps a control, and leaves out a situation that shows nothing', async () => {
		const { html, summary, covers } = await make([
			{ covers: ['a'], title: 'Fails once', command },
			{ covers: ['b'], title: 'Works', command, ...answersAtOnce },
			{ control: 'One call is enough.', title: 'Still one', command, ...answersAtOnce },
		]);

		assert.deepEqual(covers, ['a']);
		assert.match(
			summary,
			/"Fails once": 2 calls instead of 1; .*left out "Works": both commits make the same calls/,
		);
		assert.match(html, /One call is enough\./);
		assert.doesNotMatch(html, /<h2>Works/);
	});

	it('refuses a page without a difference, and a situation that calls nothing', async () => {
		await assert.rejects(make([{ covers: ['b'], title: 'Works', command, ...answersAtOnce }]), /left out "Works"/);
		await assert.rejects(
			make([{ covers: ['b'], title: 'Quiet', command: `${command} no` }]),
			/made no call .*no rate/s,
		);
	});

	it('says when a control differs after all', async () => {
		const { summary } = await make([
			{ covers: ['a'], title: 'Fails once', command },
			{ control: 'It stays.', title: 'Also fails', command },
		]);

		assert.match(summary, /"Also fails" is a `control`, and its calls differ/);
	});
});
