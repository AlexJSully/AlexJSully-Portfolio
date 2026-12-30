import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DRAG, DRAG_BY_SHARE, THINGS } from '../../test-support/map-page.mjs';
import { ACTION_NAMES } from './capture.mjs';
import { joinWaits, sayStep } from './say-step.mjs';
import { nameThings } from './scene-setup.mjs';

const named = (step) => sayStep(nameThings([step], THINGS)[0], true);

describe('joinWaits', () => {
	it('joins the waits in a row that are for the same size of the page', () => {
		const wait = (value, on) => ({ action: 'wait', value, on });

		assert.deepEqual(joinWaits([wait('100'), wait('200'), wait('300', 'mobile'), wait('400', 'desktop')]), [
			wait('300'),
			wait('300', 'mobile'),
			wait('400', 'desktop'),
		]);
	});
});

describe('sayStep', () => {
	it('names things, roles and texts as a person does, and shows any other selector as code', () => {
		assert.equal(named(DRAG), 'Drag from the depot to the home');
		assert.equal(
			named({ ...DRAG, value: 'the home > the depot' }),
			'Drag from the depot to the home, then to the depot',
		);
		assert.equal(named({ action: 'click', selector: 'the home' }), 'Tap the home');
		assert.equal(sayStep({ action: 'click', selector: 'role=button[name="Send"]' }), 'Click the button "Send"');
		assert.equal(
			sayStep({ action: 'fill', selector: 'role=textbox[name="Mail"] >> visible=true', value: 'a' }),
			'Type `a` into the field "Mail"',
		);
		assert.equal(sayStep({ action: 'scrollTo', selector: 'text="Prices"' }), 'Scroll to "Prices"');
		assert.equal(sayStep({ action: 'click', selector: '#menu', on: 'mobile' }), 'Click `#menu` (phone only)');
	});

	it('tells the kinds of drags apart', () => {
		assert.equal(sayStep(DRAG_BY_SHARE), 'Drag `canvas` from 23.1%,14.2% to 64.1%,49.8%');
		assert.equal(sayStep({ action: 'drag', selector: '#slide', value: '90%' }), 'Drag `#slide` to 90%');
		assert.equal(sayStep({ action: 'drag', selector: '#card', value: '#list' }), 'Drag `#card` onto `#list`');
	});

	it('has words for every action', () => {
		for (const action of ACTION_NAMES) {
			assert.match(sayStep({ action, selector: '#x', value: '1' }), /^[A-Z][^{}[\]]+$/, action);
		}
	});
});
