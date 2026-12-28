import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startExample } from '../../test-support/example-site.mjs';
import { STAGE } from '../../test-support/forms.mjs';
import { buildDataFlow } from './data-flow.mjs';

const program = (saved) => `const mode = process.argv[2];
console.log('stage read: [{"id":"a"},{"id":"b"}]');
console.log('stage save: ' + (mode === 'same' ? '[]' : mode === 'random' ? '[{"id":"' + Math.random() + '"}]' : '${saved}'));
process.exitCode = mode === 'fail' ? 3 : 0;`;

describe('buildDataFlow', () => {
	let example;

	before(async () => {
		example = await startExample();
		writeFileSync(join(example.live.run.dir, 'base', 'a.cjs'), program('[{"id":"a"}]'));
		writeFileSync(join(example.live.run.dir, 'head', 'a.cjs'), program('[{"id":"a"},{"id":"b"}]'));
	});
	after(() => example.stop());

	const make = (command) =>
		buildDataFlow(
			{ ...example.live, mayContinue: () => false },
			{
				title: 'b is kept',
				summary: 'x',
				input: 'x',
				key: 'id',
				command,
				stages: [STAGE, { ...STAGE, id: 'save', role: 'sink' }],
			},
		);

	it('follows the records through both commits', async () => {
		const { html, summary } = await make('node a.cjs');

		assert.equal(summary, '1 of 2 records is treated differently; 2 reach the end, and 1 did before');
		assert.match(html, /<h1>b is kept<\/h1>/);
	});

	it('refuses a command that fails, differs in every run, or shows no difference', async () => {
		await assert.rejects(make('node a.cjs fail'), /ended with exit code 3 on base/);
		await assert.rejects(make('node a.cjs random'), /prints other records in every run on base/);
		await assert.rejects(make('node a.cjs same'), /both commits treat every record alike/);
	});
});
