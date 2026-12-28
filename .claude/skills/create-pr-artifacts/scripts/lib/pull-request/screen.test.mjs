import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CHANGE, problemsOf } from '../../test-support/forms.mjs';
import { chooseScreen, describeScreen, otherScreen, sizesOf } from './screen.mjs';

const REASON = 'The user asked for it.';
const PHONE = { screen: { show: 'phone', reason: REASON } };
const DESKTOP = { screen: { show: 'desktop', reason: REASON } };

describe('chooseScreen', () => {
	for (const [what, change, isMobileApp, expected, sizes] of [
		['a change of which nothing says that it is for phones', {}, false, 'desktop', ['desktop', 'mobile']],
		['a change that is made for phones', PHONE, false, 'phone', ['desktop', 'mobile']],
		['a mobile app', {}, true, 'phone', ['mobile']],
		['a mobile app that the user wants on a desktop', DESKTOP, true, 'desktop', ['desktop', 'mobile']],
	]) {
		it(`shows ${what} on a ${expected}`, () => {
			const screen = chooseScreen(change, isMobileApp);

			assert.equal(screen.show, expected);
			assert.deepEqual(sizesOf(screen), sizes);
			assert.match(describeScreen(screen), new RegExp(`^Shown on a ${expected}: .*[^.]\\. `));
		});
	}
});

describe('otherScreen', () => {
	it('names the one that was not chosen', () =>
		assert.deepEqual(['phone', 'desktop'].map(otherScreen), ['desktop', 'phone']));
});

describe('the screen in the change form', () => {
	const problemsWith = (screen) => problemsOf({ change: { ...CHANGE, screen } });

	it('may be left out, or be a phone or a desktop with the reason', async () => {
		assert.deepEqual(await problemsWith(undefined), []);
		assert.deepEqual(await problemsWith(PHONE.screen), []);
	});

	it('refuses another screen, and one without a reason', async () => {
		assert.match((await problemsWith({ show: 'tablet', reason: REASON })).join(), /screen\.show: must be one of/);
		assert.match((await problemsWith({ show: 'phone' })).join(), /screen\.reason: needs text/);
	});
});
