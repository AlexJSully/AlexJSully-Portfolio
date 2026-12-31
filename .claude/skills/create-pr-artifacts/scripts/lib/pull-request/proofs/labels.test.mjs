import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitsOf } from '../../../test-support/commits.mjs';
import { COMMITS, GOOD } from '../../../test-support/forms.mjs';
import { proveEdits, proveHeadings } from './labels.mjs';

describe('proveHeadings', () => {
	it('lists the headings of each page, without those that a statement stands under or that a diagram shows', () => {
		const labels = [
			{ path: 'bug-fix.title', text: 'The menu did not open' },
			{ path: 'bug-fix.cases[0].title', text: 'Press Menu' },
			{ path: 'code-tour.stops[0].title', text: 'It returns both' },
			{ path: 'code-tour.flow.nodes[0].label', text: 'main()' },
			{ path: 'code-tour.flow.title', text: 'From a click to the menu' },
			{ path: 'terms[0].term', text: 'Menu' },
			{ path: 'sources.docs.name', text: 'The guide' },
		];
		const entries = proveHeadings(labels, [{ about: 'It returns both' }]);

		assert.deepEqual(
			entries.map(({ path, text }) => [path, text]),
			[
				['bug-fix.headings', 'Headings of this page:\n- The menu did not open\n- Press Menu'],
				['code-tour.headings', 'Headings of this page:\n- From a click to the menu'],
			],
		);
		assert.ok(entries.every(({ isCompound, evidence }) => isCompound && evidence.length === 1));
	});

	it('returns nothing when every heading is judged with a statement', () => {
		assert.deepEqual(proveHeadings([{ path: 'a.title', text: 'x' }], [{ about: 'x' }]), []);
	});
});

describe('proveEdits', () => {
	it('returns each edit, how a caller notices a missed one, and the definition on each commit that has it', async () => {
		const [edit, ...others] = await proveEdits(GOOD, COMMITS);

		assert.deepEqual(others, []);
		assert.equal(edit.path, 'contract.entries[0].calls');
		assert.equal(edit.about, 'The module: x');
		assert.equal(
			edit.text,
			"A caller has this, and changes it.\nBefore:\nimport { x } from 'gone';\nAfter:\n(nothing)\nWho does nothing: Build fails.\nWhat it means for a caller: Breaking.",
		);
		assert.deepEqual(edit.evidence, [{ name: 'gone.ts, lines 1 to 1, before the change', text: '> 1: x' }]);
		assert.equal(edit.recorded, 'contract');
	});

	it('says when a definition is longer than what an auditor is shown', async () => {
		const [entry] = GOOD.contract.entries;
		const before = { ...entry.before, lines: [1, 50] };
		const commits = commitsOf({ 'base:gone.ts': 'x\n'.repeat(50) });
		const [edit] = await proveEdits({ contract: { entries: [{ ...entry, before }] } }, commits);

		assert.match(edit.evidence[0].text, /\n> 40: x\n\(10 more lines\)$/);
	});

	it('says that the result differs where the call stays, and leaves out what asks nothing of a caller', async () => {
		const [entry] = GOOD.contract.entries;
		const edits = await proveEdits(
			{
				contract: {
					entries: [
						{ ...entry, notice: 'safe', calls: undefined },
						{
							...entry,
							notice: 'result',
							impact: 'improvement',
							calls: { before: 'x()' },
							outcome: { notRun: 'x' },
						},
					],
				},
			},
			COMMITS,
		);

		assert.equal(edits.length, 1);
		assert.equal(edits[0].recorded, undefined);
		assert.match(
			edits[0].text,
			/^A caller has this, and what comes out differs\.\nBefore:\nx\(\)\nAfter:\n\(the same call\)\n[\s\S]*Same code, other result\.\nWhat it means for a caller: An improvement, not breaking\.$/,
		);
		assert.deepEqual(await proveEdits({ contract: { skip: 'x' } }, COMMITS), []);
		assert.deepEqual(await proveEdits({}, COMMITS), []);
	});
});
