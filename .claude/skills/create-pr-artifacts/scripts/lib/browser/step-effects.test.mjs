import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { actsDifferently, readSnapshot } from './step-effects.mjs';

const step = (before, after) => ({ before: readSnapshot(before), after: readSnapshot(after) });

describe('readSnapshot', () => {
	it('keeps the words and the states, and leaves out roles, addresses and levels', () => {
		const snapshot = `- heading "Your orders" [level=2]
- link "All":
  - /url: http://localhost:4100/all
- 'switch "Mail: on" [checked]'
- textbox "Name": Sam
- text: 3 open`;
		const { words, states } = readSnapshot(snapshot);

		assert.deepEqual([...words], ['Your', 'orders', 'All', 'Mail', 'on', 'Name', 'Sam', '3', 'open']);
		assert.deepEqual(states, { '[checked]': 1 });
	});
});

describe('actsDifferently', () => {
	const same = step('- button "Add"', '- button "Add"\n- text: Total 10');

	it('takes a step for the same when only the markup and the words around its result differ', () => {
		const head = step(
			'- heading "New" [level=1]\n- link "Add"',
			'- heading "New" [level=1]\n- link "Add"\n- text: Total 10',
		);

		assert.equal(actsDifferently({ base: same, head }), false);
	});

	it('finds another result, whichever commit gives it', () => {
		const head = step('- button "Add"', '- button "Add"\n- text: Total 12');
		const nothing = step('- button "Add"', '- button "Add"');

		assert.equal(actsDifferently({ base: same, head }), true);
		assert.equal(actsDifferently({ base: nothing, head: same }), true);
		assert.equal(actsDifferently({ base: same, head: nothing }), true);
	});

	it('finds words that only one commit takes away, but not a renamed label that goes with the rest', () => {
		const closes = step('- text: Offer\n- button "Close"', '- button "Close"');
		const stays = step('- text: Offer\n- button "Close"', '- text: Offer\n- button "Close"');
		const renamed = step('- text: Deal\n- button "Close"', '- button "Close"');

		assert.equal(actsDifferently({ base: stays, head: closes }), true);
		assert.equal(actsDifferently({ base: closes, head: stays }), true);
		assert.equal(actsDifferently({ base: closes, head: renamed }), false);
	});

	it('finds a control that switches on one commit alone', () => {
		const works = step('- switch "Mail"', '- switch "Mail" [checked]');
		const broken = step('- switch "Mail"', '- switch "Mail"');

		assert.equal(actsDifferently({ base: broken, head: works }), true);
		assert.equal(actsDifferently({ base: works, head: works }), false);
	});

	it('does not count what differs between two plays of one commit', () => {
		const at = (time) => step('- button "Add"', `- text: ${time}`);

		assert.equal(
			actsDifferently({ base: at('11'), baseAgain: at('12'), head: at('13'), headAgain: at('14') }),
			false,
		);
	});
});
