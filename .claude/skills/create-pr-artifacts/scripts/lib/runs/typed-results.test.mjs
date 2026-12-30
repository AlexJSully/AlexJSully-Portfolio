import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readStages } from './read-stages.mjs';
import { findTypedResult } from './typed-results.mjs';

const INPUT = '{"id":"a","mail":"sam"}';
const sidesOf = (...lines) => [readStages([`stage in: [${INPUT}]`, ...lines].join('\n'), 'id', ['in', 'out'])];

describe('findTypedResult', () => {
	it('finds a value that comes out, that no record holds, and that the program holds', () => {
		const sides = sidesOf('stage out: [{"id":"a","state":"accepted","total":1400}]');

		assert.deepEqual(findTypedResult(["row.state = 'accepted'"], [INPUT], sides), {
			stage: 'out',
			value: 'accepted',
		});
		assert.deepEqual(findTypedResult(['row.total = 1400'], [INPUT], sides), { stage: 'out', value: '1400' });
	});

	it('finds one that a command holds without quotes', () => {
		const sides = sidesOf('stage out: [{"id":"a","state":"accepted"}]');

		assert.equal(findTypedResult(['node run.mjs --state accepted'], [INPUT], sides)?.value, 'accepted');
	});

	it('takes a value that is a part of another word or number, or a name of the program', () => {
		const sides = sidesOf('stage out: [{"id":"a","state":"open","total":100}]');

		for (const program of [
			'print(openOrders(rows))',
			'listen(8100)',
			'wait(100.5)',
			'open("rows.json")',
			'open.write(rows)',
			'files.open',
			'open = rows',
		]) {
			assert.equal(findTypedResult([program], [INPUT], sides), null, program);
		}

		assert.equal(findTypedResult(["if (state === 'open') stop()"], [INPUT], sides)?.value, 'open');
	});

	it('takes a sentence that a record holds, and a number that is too short to tell', () => {
		const said = 'the record has no address';
		const sides = sidesOf('stage out: [{"id":"a","total":12}]', `refused out: {"a":"${said}"}`);

		assert.equal(findTypedResult([`print('${said}', 12)`], [INPUT, `note: ${said}`], sides), null);
	});

	it('finds a reason that the program words itself, also around a value that it fills in', () => {
		const sides = sidesOf('stage out: []', 'refused out: {"a":"the record has no address"}');

		for (const program of [
			"print('the record has no address')",
			'print(`the record has no ${field}`)',
			'fmt.Sprintf("the record has no %s", field)',
			'print(f"the record has no {field}")',
		]) {
			assert.equal(findTypedResult([program], [INPUT], sides)?.value, 'the record has no address', program);
		}
	});

	it('takes what the project says, what goes in, and a word that is too short to tell', () => {
		const sides = sidesOf('stage out: [{"id":"a","mail":"sam","ok":"yes"}]', 'refused out: {"b":"no @ in it"}');

		assert.equal(findTypedResult(["check('sam', 'yes'); print(error.message)"], [INPUT], sides), null);
		assert.equal(
			findTypedResult(
				["config('accepted')"],
				[INPUT, 'state: accepted'],
				sidesOf('stage out: [{"id":"accepted"}]'),
			),
			null,
		);
	});
});
