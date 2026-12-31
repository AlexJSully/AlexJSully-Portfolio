import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AUDIT, PULL } from '../../test-support/pull-request.mjs';
import { drawRecord, fileNameOf } from './draw.mjs';

/** A record of each artifact that needs little to be drawn. */
const RECORDS = {
	contract: {
		form: {
			summary: 'One is new.',
			entries: [
				{
					covers: ['a'],
					notice: 'build',
					where: 'The module',
					find: 'one',
					use: 'two',
					calls: { before: 'one', after: 'two' },
					affects: 'Code that imports it.',
					action: 'Rename it.',
					ifNothing: 'The build fails.',
					outcome: { notRun: 'It needs a licence.' },
					what: 'Names it.',
					after: { name: 'two', signature: 'two', file: 'a.ts', lines: [2, 2] },
				},
			],
		},
		measured: { left: [null], outcomes: [null] },
	},
	'code-tour': {
		form: { summary: 'Adds one.', stops: [{ title: 'Parser', file: 'a.ts', lines: [1, 1], note: 'Reads.' }] },
		measured: {
			stops: [{ side: 'head', excerpt: { rows: [{ number: 1, text: 'x', changed: true }], hidden: 0 } }],
		},
	},
	demo: {
		form: { title: 'Menu', summary: 'It opens.', scenes: [] },
		measured: { compared: false, steps: ['Click it'], notes: [], video: 'demo.mp4' },
	},
};

describe('fileNameOf', () => {
	it('names a page, and Markdown for a demo', () =>
		assert.deepEqual(['contract', 'demo'].map(fileNameOf), ['contract.html', 'demo.md']));
});

describe('drawRecord', () => {
	for (const [name, { form, measured }] of Object.entries(RECORDS)) {
		const record = { name, pr: { ...PULL, terms: [], sources: {} }, form, measured };

		it(`gives the same ${name} twice, which only its audit changes`, () => {
			const draft = drawRecord(record);
			const finished = drawRecord(record, AUDIT);

			assert.equal(drawRecord(JSON.parse(JSON.stringify(record))), draft);
			assert.match(draft, /Draft, not checked yet/);
			assert.doesNotMatch(finished, /Draft/);
			assert.match(finished, /compared 4 statements/);
		});

		it(`ends the ${name} with how it was made and how to repeat it`, () =>
			assert.match(drawRecord(record, AUDIT), /How this was made, and how to repeat it/));
	}
});
