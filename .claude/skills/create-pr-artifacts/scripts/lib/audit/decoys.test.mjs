import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitsOf } from '../../test-support/commits.mjs';
import { makeDecoys, mixIn } from './decoys.mjs';

const lines = (word) => Array.from({ length: 20 }, (_, index) => `${word}(${index});`).join('\n');
const COMMITS = commitsOf({ 'head:invoices.ts': lines('sendInvoice'), 'head:a.ts': lines('openMenu') });
const NONE = commitsOf({ 'head:a.ts': lines('openMenu') });
const BEHAVIOURS = [
	{
		situation: 'A visitor presses Menu.',
		before: 'The menu stays closed.',
		after: 'The menu opens.',
		files: ['a.ts'],
	},
	{ situation: 'It is pressed twice.', before: 'Two menus open.', after: 'One menu opens.', files: ['a.ts'] },
];

const statement = (index, rest) => ({
	id: `s${index}`,
	path: `demo.steps[${index}]`,
	text: `The menu opens in step ${index}.`,
	files: ['a.ts'],
	evidence: [{ name: 'a.ts, line 1', text: '> 1: openMenu(0);' }],
	...rest,
});
const many = (count, rest) => Array.from({ length: count }, (_, index) => statement(index, rest));

describe('makeDecoys', () => {
	it('puts what the data says of the change beside code that is about something else', async () => {
		const waiting = many(20);
		const decoys = await makeDecoys(waiting, waiting, 0, COMMITS, BEHAVIOURS);
		const said = BEHAVIOURS.flatMap(({ before, after }) => [before, after]);

		assert.equal(decoys.length, 3);
		assert.ok(decoys.every(({ text }) => said.includes(text)));
		assert.ok(decoys.every(({ evidence }) => /^invoices\.ts, lines 7 to 14/.test(evidence[0].name)));
	});

	it('takes statements when the data says too little, but no diagram or term, and evidence of another one', async () => {
		const other = statement(9, {
			text: 'An invoice is sent.',
			files: ['b.ts'],
			evidence: [{ name: 'b.ts, line 1', text: '> 1: sendInvoice(0);' }],
		});
		const waiting = [statement(0), statement(1, { isCompound: true }), other];
		const decoys = await makeDecoys(waiting, waiting, 0, NONE);

		assert.deepEqual(decoys.map(({ id }) => id).toSorted(), ['s0', 's9']);
		assert.equal(decoys.find(({ id }) => id === 's0').evidence[0].name, 'b.ts, line 1');
	});

	it('ends each with a period, and gives no two the evidence of one statement', async () => {
		const others = ['b.ts', 'c.ts'].map((file, index) =>
			statement(10 + index, {
				text: `An invoice is sent from ${file}.`,
				files: [file],
				evidence: [{ name: `${file}, line 1`, text: '> 1: sendInvoice(0);' }],
			}),
		);
		const behaviours = [
			{ situation: 'Menu is pressed', before: 'It stays shut', after: 'It opens!', files: ['a.ts'] },
		];
		const decoys = await makeDecoys([statement(0), ...others], others, 0, NONE, behaviours);

		assert.deepEqual(decoys.map(({ text }) => text).toSorted(), ['It opens!', 'It stays shut.']);
		assert.deepEqual(decoys.map(({ evidence }) => evidence[0].name).toSorted(), ['b.ts, line 1', 'c.ts, line 1']);
	});

	it('gives each lines of another file while the project has enough of them', async () => {
		const files = ['pay.ts', 'post.ts', 'print.ts', 'pack.ts'];
		const commits = commitsOf(Object.fromEntries(files.map((file) => [`head:${file}`, lines('sendInvoice')])));

		for (const attempt of [0, 1, 2, 3, 4, 5]) {
			const decoys = await makeDecoys(many(20), many(20), attempt, commits, BEHAVIOURS);

			assert.equal(new Set(decoys.map(({ evidence }) => evidence[0].name)).size, 3);
		}
	});

	it('takes only code for evidence, because a text can prove many a statement in other words', async () => {
		const prose = commitsOf({ 'head:guide.md': lines('sendInvoice'), 'head:NOTES.txt': lines('sendInvoice') });
		const readme = (evidence) => statement(9, { text: 'A letter.', files: ['README.md'], evidence });
		const quote = { name: 'Description of #7, which a person wrote', text: 'Bills go out.' };
		const other = statement(8, {
			files: ['b.ts'],
			evidence: [quote, { name: 'b.ts, line 1', text: '> 1: sendInvoice(0);' }],
		});
		const decoysOf = (others) => makeDecoys([statement(0)], others, 0, prose);

		assert.deepEqual(await decoysOf([readme([{ name: 'README.md, line 1', text: 'Bills go out.' }])]), []);
		assert.deepEqual(
			(await decoysOf([other])).map(({ evidence }) => evidence.map(({ name }) => name)),
			[['b.ts, line 1']],
		);
	});

	it('makes none of evidence that shares words with the statement', async () => {
		const about = commitsOf({ 'head:other.ts': lines('openMenuStep') });

		assert.deepEqual(await makeDecoys(many(3), many(3), 0, about), []);
	});

	it('makes the same ones for the same audit, others once it is done again, and none for nothing', async () => {
		const waiting = many(20);
		const textsOf = async (attempt) =>
			(await makeDecoys(waiting, waiting, attempt, COMMITS, BEHAVIOURS)).map(({ text }) => text);
		const [first, again, next] = await Promise.all([textsOf(0), textsOf(0), textsOf(1)]);

		assert.deepEqual(again, first);
		assert.notDeepEqual(next, first);
		assert.deepEqual(await makeDecoys([], [], 0, COMMITS, BEHAVIOURS), []);
	});

	it('makes at most six, and never more than there are statements', async () => {
		const counted = async (count) => (await makeDecoys(many(count), many(count), 0, COMMITS)).length;

		assert.deepEqual([await counted(1), await counted(5), await counted(80)], [1, 2, 6]);
	});
});

describe('mixIn', () => {
	it('keeps the statements in order, those of a page together, with each decoy somewhere on its page', () => {
		const waiting = [...many(4), { id: 'c', path: 'contract.summary', text: 'x' }];
		const decoy = { id: 'd', path: 'contract.summary', text: 'y' };
		const mixed = mixIn(waiting, [decoy], 0);

		assert.deepEqual(
			mixed.filter(({ isDecoy }) => !isDecoy).map(({ statement: { id } }) => id),
			waiting.map(({ id }) => id),
		);
		assert.ok(mixed.findIndex(({ isDecoy }) => isDecoy) >= 4);
		assert.deepEqual(mixIn(waiting, [decoy], 0), mixed);
	});
});
