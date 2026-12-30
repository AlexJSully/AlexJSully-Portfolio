import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startExample } from '../../test-support/example-site.mjs';
import { ARCHITECTURE, RECORDED, SERVICE } from '../../test-support/forms.mjs';
import { makePage } from '../../test-support/recorded.mjs';
import { CliError } from '../core/cli-error.mjs';
import { measureArchitecture } from './architecture.mjs';

const program = (saved) => `const mode = process.argv[2];
console.log('stage a: [{"id":"x"},{"id":"y"}]');
console.log('stage b: ' + (mode === 'same' ? '[]' : mode === 'random' ? '[{"id":"' + Math.random() + '"}]' : '${saved}'));
process.exitCode = mode === 'fail' ? 3 : 0;
if (mode === 'ask') fetch(process.env.RATES_URL);`;

/** The architecture form with something in place of its recorded records. */
const withRecorded = (recorded) => ({ ...ARCHITECTURE, data: { ...ARCHITECTURE.data, recorded } });

describe('measureArchitecture', () => {
	let example;

	before(async () => {
		example = await startExample();
		writeFileSync(join(example.live.run.dir, 'base', 'a.cjs'), program('[{"id":"x"}]'));
		writeFileSync(join(example.live.run.dir, 'head', 'a.cjs'), program('[{"id":"x"},{"id":"y"}]'));
	});
	after(() => example.stop());

	const never = () => assert.fail('this must not run');
	const make = (command, services) => {
		const form = withRecorded({ ...RECORDED, files: [], command, services });
		const live = { ...example.live, mayContinue: () => false };

		return makePage(
			'architecture',
			live.run,
			form,
			measureArchitecture(form, async () => live),
		);
	};

	it('adds what happens to each record on both commits', async () => {
		const { text, summary, isPartial } = await make('node a.cjs');

		assert.equal(summary, '1 of 2 records is treated differently; 2 reach the end, and 1 did before');
		assert.equal(isPartial, false);
		assert.match(text, /<h2>How the data flows<\/h2>[\s\S]*<h2>What happens to each record<\/h2>/);
	});

	it('makes the page without the records when they cannot be recorded, and says why', async () => {
		for (const [command, reason] of [
			['node a.cjs fail', /^without recorded records: .*ended with exit code 3 on base/],
			['node a.cjs random', /prints other records in every run on base/],
			['node a.cjs same', /both commits treat every record alike/],
		]) {
			const { text, summary, isPartial } = await make(command);

			assert.match(summary, reason);
			assert.equal(isPartial, true);
			assert.match(text, /How the data flows/);
			assert.doesNotMatch(text, /What happens to each record/);
		}
	});

	it('makes no page when the records cannot be followed and a sentence rests on them', async () => {
		const cited = { ...ARCHITECTURE, summary: 'It keeps both records.[^run]' };
		const refuse = (form) => measureArchitecture(form, () => Promise.reject(new CliError('not approved:\nwhy')));

		await assert.rejects(refuse(cited), {
			name: 'CliError',
			message: /^a sentence names \[\^run\], and the records could not be followed: not approved:\nwhy$/,
		});

		// What a program holds is no sentence.
		const files = [{ path: 'a.cjs', text: 'const other = /[^run]/;' }];

		assert.equal((await refuse(withRecorded({ ...RECORDED, files }))).isPartial, true);
	});

	it('makes the page without the records when a stand-in could not answer', async () => {
		const answers = [{ call: 'GET /*', headers: { 'x-note': 'a\nb' } }];
		const { summary, isPartial } = await make('node a.cjs ask', [{ ...SERVICE, answers }]);

		assert.match(summary, /^without recorded records: the stand-in of "Rates" could not answer `GET \//);
		assert.equal(isPartial, true);
	});

	it('does the same when the code may not run, and hides no other error', async () => {
		const refuse = (error) => measureArchitecture(ARCHITECTURE, () => Promise.reject(error));

		assert.match((await refuse(new CliError('not approved'))).summary, /^without recorded records: not approved$/);
		await assert.rejects(refuse(new TypeError('a fault')), /a fault/);
	});

	it('runs nothing when there is nothing to record', async () => {
		const renamed = { ...ARCHITECTURE, data: { skip: 'It only renames.' } };

		assert.equal((await measureArchitecture(renamed, never)).summary, 'without a data diagram: It only renames.');
		assert.equal((await measureArchitecture(withRecorded(undefined), never)).summary, null);
		assert.equal(
			(await measureArchitecture(withRecorded({ skip: 'No code runs here.' }), never)).summary,
			'without recorded records: No code runs here.',
		);
	});
});
