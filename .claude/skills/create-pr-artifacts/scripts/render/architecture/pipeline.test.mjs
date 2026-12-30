import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { followRecords, readStages } from '../../lib/runs/read-stages.mjs';
import { PULL } from '../../test-support/pull-request.mjs';
import { describeFlow, renderPipeline } from './pipeline.mjs';

const STAGE = { id: 'read', role: 'source', label: 'Read', note: 'Reads a line.', file: 'a.ts', lines: [1, 2] };

const STAGES = [
	STAGE,
	{ ...STAGE, id: 'check', role: 'check', label: 'Check', only: 'head' },
	{ ...STAGE, id: 'save', role: 'sink', label: 'Save' },
];
const ROWS = '[{"id":"a","total":"1"},{"id":"b","total":"<2>"}]';
const base = readStages(`stage read: ${ROWS}\nstage save: ${ROWS}`, 'id', ['read', 'save']);
const head = readStages(
	`stage read: ${ROWS}\nstage check: [{"id":"a","total":"1"}]\nrefused check: {"b":"no <number>"}\nstage save: [{"id":"a","total":"1"}]`,
	'id',
	['read', 'check', 'save'],
);
const records = followRecords(STAGES, { base, head });
const { html, notes } = renderPipeline(PULL, {
	input: 'Made-up orders.',
	command: 'node a.js',
	stages: STAGES,
	records,
	services: [],
	files: [],
});

describe('renderPipeline', () => {
	it('says first what it comes to, and in a note what the records are', () => {
		assert.match(
			html,
			/1 of 2 records is treated differently; 1 reaches the end, and 2 did before\. Made-up orders\./,
		);
		assert.match(notes[0], /`node a\.js` on both commits/);
	});

	it('marks the records as made up, above what happens to them', () => {
		assert.match(
			html,
			/<h2>What happens to each record<\/h2>[^\n]*?<p class="made-up"><span class="chip chip--made"><span class="sign" aria-hidden="true">✎<\/span>Made-up data<\/span> <span>What each commit does with these records was recorded/,
		);
	});

	it('draws a lane for each record on both commits, and says the same in words', () => {
		assert.match(html, /aria-label="Before: a passes as it is, b passes as it is"/);
		assert.match(html, /aria-label="After: a passes as it is, b refused"/);
		assert.match(html, /Before: there is no such stage\./);
		assert.match(html, /The underlined ones are treated differently at some stage\./);
		assert.match(html, /1 out<br>1 refused/);
	});

	it('shows what happens to a record that the commits treat differently, and folds the others', () => {
		const [, told, folded] =
			/What happens to each record(.*)<summary>1 record that both commits treat alike(.*)/s.exec(html);

		assert.match(told, /2\. <code translate="no">b<\/code>/);
		assert.match(told, /Refused: no &lt;number&gt;/);
		assert.doesNotMatch(told, /1\. <code/);
		assert.match(folded, /Every stage passes it on as it is\./);
	});

	it('shortens a long value around what differs in it', () => {
		const row = (end) => `[{"id":"a","total":"${'x'.repeat(200)}${end}${'y'.repeat(200)}"}]`;
		const stages = [STAGE, STAGES[2]];
		const side = (end) => readStages(`stage read: ${row('one')}\nstage save: ${row(end)}`, 'id', ['read', 'save']);
		const { html: shown } = renderPipeline(PULL, {
			input: 'x',
			command: 'node a.js',
			stages,
			records: followRecords(stages, { base: side('one'), head: side('two') }),
			services: [],
			files: [],
		});

		assert.match(shown, />…x+oney+…<\/code> → <code translate="no">…x+twoy+…</);
		assert.doesNotMatch(shown, /x{100}|y{100}/);
	});

	it('links a stage to its lines on the commit that has it', () =>
		assert.match(html, new RegExp(`blob/${PULL.headSha}/a\\.ts#L1-L2`)));

	it('links a stage that is gone to its lines on the base commit', () => {
		const gone = { ...STAGE, id: 'old', role: 'check', label: 'Old', file: 'old.ts', only: 'base' };
		const stages = [STAGE, gone, STAGES[2]];
		const side = (ids) =>
			readStages(ids.map((id) => `stage ${id}: [{"id":"a","total":"1"}]`).join('\n'), 'id', ids);
		const { html: shown } = renderPipeline(PULL, {
			input: 'x',
			command: 'node a.js',
			stages,
			records: followRecords(stages, { base: side(['read', 'old', 'save']), head: side(['read', 'save']) }),
			services: [],
			files: [],
		});

		assert.match(shown, new RegExp(`blob/${PULL.baseSha}/old\\.ts#L1-L2`));
	});
});

describe('describeFlow', () => {
	it('counts the records that differ, and those that reach the end', () => {
		assert.equal(
			describeFlow(records),
			'1 of 2 records is treated differently; 1 reaches the end, and 2 did before',
		);
		assert.match(describeFlow(records.slice(0, 1)), /^0 of 1 record are .*1 reaches the end, as many as before$/);
	});
});
