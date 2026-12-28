import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { judgeRun, judgeRuns, selectorsOf } from './judge-run.mjs';

const met = (outcome, expect) => judgeRun(outcome, expect).map(({ isMet }) => isMet);

describe('holding a run to what is right', () => {
	it('looks for texts whatever their line breaks, and for exit codes and the last status', () => {
		assert.deepEqual(met({ text: 'total\n 15', exit: 0 }, { has: 'total 15', lacks: 'NaN', exit: 0 }), [
			true,
			true,
			true,
		]);
		assert.deepEqual(met({ text: 'NaN', exit: null }, { has: 'total', lacks: 'NaN', exit: 0 }), [
			false,
			false,
			false,
		]);
		assert.deepEqual(met({ text: '', statuses: [500, 200] }, { status: 200 }), [true]);
	});

	it('holds a page to its selectors, and to every step that could be done', () => {
		const page = { text: '', png: Buffer.from('x'), visible: { nav: true, '#old': true } };
		const expect = { shows: 'nav', hides: '#old' };

		assert.deepEqual(selectorsOf(expect), ['nav', '#old']);
		assert.deepEqual(met(page, expect), [true, true, false]);
		assert.equal(met({ ...page, failed: { title: 'Click x' } }, { shows: 'nav' })[0], false);
	});

	it('counts the wrong runs, and picks one to show', () => {
		const outcomes = ['a', 'b', 'a'].map((text) => ({ text }));
		const wanting = judgeRuns(outcomes, { has: 'a' }, true);

		assert.deepEqual([wanting.outcome.text, wanting.wrong, wanting.runs], ['b', 1, 3]);
		assert.equal(judgeRuns(outcomes, { has: 'b' }, false).outcome.text, 'b');
		assert.equal(judgeRuns(outcomes, { has: 'c' }, false).wrong, 3);
	});
});
