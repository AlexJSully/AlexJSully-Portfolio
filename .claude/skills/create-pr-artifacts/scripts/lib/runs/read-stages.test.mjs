import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_RECORDS, followRecords, linesOf, linesOfFile, readStages } from './read-stages.mjs';

const read = (lines, ids = ['in', 'check', 'out']) => readStages(lines.join('\n'), 'id', ids);
const STAGES = [{ id: 'in' }, { id: 'check' }, { id: 'out' }];
const A = '{"id":"a","total":"1","at":{"city":"x"}}';

describe('reading the stages that a command prints', () => {
	it('names every value inside a record, counts a record that comes twice, and ignores other lines', () => {
		const { in: first } = read(['hello', `stage in: [${A},${A}]`, 'stage check: []', 'stage out: []']);

		assert.deepEqual(first.records.get('a'), {
			value: { id: 'a', total: '1', at: { city: 'x' } },
			fields: { id: '"a"', total: '"1"', 'at.city': '"x"' },
			count: 2,
		});
	});

	it('refuses what it cannot follow, and says what to do', () => {
		assert.throws(() => read(['stage in: []']), /no line "stage <id>: \[\.\.\.\]" for check, out/);
		assert.throws(() => read(['stage other: []']), /no stage of this commit: in, check, out/);
		assert.throws(() => read(['stage in: [{']), /JSON cannot be read/);
		assert.throws(() => read(['stage in: [{"x":1}]']), /has no `id`: \{"x":1\}/);
		assert.throws(() => read(['refused in: ["a"]']), /an object with a reason/);
		assert.throws(
			() => read(['refused in: {"a":"no total","b":{"field":"total"}}']),
			/^CliError: "refused in" .* a reason in words for each record, and that of "b" is \{"field":"total"\}$/,
		);
	});
});

describe('two records of one name', () => {
	const printed = (...records) => read([`stage in: [${records.join(',')}]`, 'stage check: []', 'stage out: []']);

	it('are refused where they differ, because a page shows one of them', () => {
		assert.throws(
			() => printed(A, '{"id":"a","total":"2","at":{"city":"x"}}'),
			/^CliError: stage "in" has two records with the `id` "a" that differ, .* a name of its own$/,
		);
	});

	it('are counted where only the order of their fields differs', () => {
		assert.equal(printed(A, '{"at":{"city":"x"},"total":"1","id":"a"}').in.records.get('a').count, 2);
	});
});

describe('linesOf', () => {
	it('writes a record of a text format as its text, and any other as JSON', () => {
		assert.deepEqual(linesOf({ id: 'a', text: 'Instance: a\n* x = 1\n' }, 'id'), ['Instance: a', '* x = 1']);
		assert.deepEqual(linesOf({ id: 'a', text: 'x', total: 1 }, 'id'), [
			'{',
			'  "id": "a",',
			'  "text": "x",',
			'  "total": 1',
			'}',
		]);
	});
});

describe('linesOfFile', () => {
	it('keeps the values of a JSON file as they are written, and every other file as it is', () => {
		const text = '{\n  "price": 1.50,\n  "tags": [\n    "x"\n  ]\n}\n';

		assert.deepEqual(linesOfFile({ path: 'demo/a.json', text }), ['{', '  "price": 1.50,', '  "tags": ["x"]', '}']);
		assert.deepEqual(linesOfFile({ path: 'demo/a.yaml', text: 'a: [\n  1]\n' }), ['a: [', '  1]']);
		assert.deepEqual(linesOfFile({ path: 'demo/a.json', text: '{ broken\n' }), ['{ broken']);
	});
});

describe('following records', () => {
	const LINES = [`stage in: [${A},{"id":"b"},{"id":"c"}]`, 'stage out: [{"id":"a","total":1}]'];
	const base = read([...LINES, `stage check: [${A}]`, 'refused check: {"b":"no total"}']);

	it('says what each stage does to a record', () => {
		const [a, b, c] = followRecords(STAGES, { base, head: base });
		const steps = (record) => STAGES.map(({ id }) => record.base[id].is);

		assert.deepEqual(steps(a), ['passed', 'passed', 'altered']);
		assert.deepEqual(a.base.out.before, { id: 'a', total: '1' });
		assert.deepEqual([steps(b), b.base.check.reason], [['passed', 'refused', 'absent'], 'no total']);
		assert.deepEqual(steps(c), ['passed', 'left', 'absent']);
		assert.ok([a, b, c].every(({ isAlike }) => isAlike));
		assert.deepEqual(
			[a, b, c].map(({ reaches }) => reaches.head),
			[true, false, false],
		);
		assert.deepEqual([a.base.out.value, b.base.check.value], [{ id: 'a', total: 1 }, null]);
	});

	it('says that a field is dropped only when some record of either commit still has it there', () => {
		const head = read([`stage in: [${A}]`, `stage check: [${A}]`, `stage out: [${A}]`]);
		const [a] = followRecords(STAGES, { base, head });

		assert.equal(a.base.out.is, 'altered');
		assert.deepEqual(a.base.out.before, { id: 'a', total: '1', at: { city: 'x' } });
		assert.deepEqual(a.partsAt, ['out']);
	});

	it('says that a record passes where it only has fewer fields than before, because neither commit prints them there', () => {
		const short = read([`stage in: [${A}]`, `stage check: [${A}]`, 'stage out: [{"id":"a","total":"1"}]']);
		const [a] = followRecords(STAGES, { base: short, head: short });

		assert.deepEqual([a.base.out.is, a.base.out.before], ['passed', { id: 'a', total: '1' }]);
	});

	it('finds the stages from which a record comes out in another way', () => {
		const head = read([...LINES, `stage check: [${A},{"id":"b"}]`]);
		const [a, b] = followRecords(STAGES, { base, head });

		assert.deepEqual([a.partsAt, b.partsAt, b.isAlike], [[], ['check'], false]);
		assert.deepEqual(b.reaches, { base: false, head: false });
	});

	it('takes a stage that only one commit has for a difference when it does something to the record', () => {
		const ids = ['in', 'check', 'only', 'out'];
		const lines = [...LINES, `stage check: [${A}]`, 'refused check: {"b":"no total"}'];
		const stages = [STAGES[0], STAGES[1], { id: 'only', only: 'head' }, STAGES[2]];
		const alikeWith = (only) =>
			followRecords(stages, { base, head: read([...lines, only], ids) }).map(({ isAlike }) => isAlike);

		assert.deepEqual(alikeWith(`stage only: [${A}]`), [true, true, true]);
		assert.deepEqual(alikeWith('stage only: [{"id":"a","total":1}]'), [false, true, true]);
	});

	it('compares whole values, however long they are', () => {
		const long = (end) => {
			const row = JSON.stringify([{ id: 'a', text: `${'x'.repeat(200)}${end}` }]);

			return read([`stage in: ${row}`, `stage check: ${row}`, `stage out: ${row}`]);
		};
		const [a] = followRecords(STAGES, { base: long('1'), head: long('2') });

		assert.deepEqual([a.isAlike, a.partsAt], [false, ['in', 'check', 'out']]);
	});

	it('refuses more records than a page can show', () => {
		const many = JSON.stringify(Array.from({ length: MAX_RECORDS + 1 }, (_, id) => ({ id })));
		const side = read([`stage in: ${many}`, 'stage check: []', 'stage out: []']);

		assert.throws(
			() => followRecords(STAGES, { base: side, head: side }),
			/prints 13 records, and the page shows 12/,
		);
	});
});
