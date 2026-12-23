import { screen } from '@testing-library/react';
import { focusWithoutTabStop } from './focusWithoutTabStop';

describe('focusWithoutTabStop', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('focuses an element that takes no focus itself, dropping its tabindex once focus moves on', () => {
		document.body.innerHTML = "<section aria-label='Target'></section><button type='button'>Next</button>";
		const target = screen.getByRole('region', { name: 'Target' });

		focusWithoutTabStop(target);

		expect(target).toHaveFocus();
		expect(target).toHaveAttribute('tabindex', '-1');

		screen.getByRole('button', { name: 'Next' }).focus();

		expect(target).not.toHaveAttribute('tabindex');
	});

	it('passes its options on to the browser', () => {
		document.body.innerHTML = "<section aria-label='Target'></section>";
		const target = screen.getByRole('region', { name: 'Target' });
		const focus = jest.spyOn(target, 'focus');

		focusWithoutTabStop(target, { preventScroll: true });

		expect(focus).toHaveBeenCalledWith({ preventScroll: true });
	});
});
