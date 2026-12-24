import { MAIN_CONTENT_ID } from '@constants/routes';
import { fireEvent, render, screen } from '@testing-library/react';
import { type ReactElement, useRef } from 'react';
import { useFocusReturn } from './useFocusReturn';

/** Renders a region that remembers where focus came from and has a button that returns it. */
function SampleRegion({ openerShown = true }: Readonly<{ openerShown?: boolean }>): ReactElement {
	const regionRef = useRef<HTMLElement>(null);
	const { rememberFocus, restoreFocus } = useFocusReturn(regionRef);

	return (
		<>
			<main id={MAIN_CONTENT_ID} />
			{openerShown ? <button type='button'>Opener</button> : null}
			<button type='button'>Other</button>
			<section onFocus={(event) => rememberFocus(event.relatedTarget)} ref={regionRef}>
				<button type='button'>Inside</button>
				<button onClick={restoreFocus} type='button'>
					Close
				</button>
			</section>
		</>
	);
}

describe('useFocusReturn', () => {
	const getButton = (name: string): HTMLElement => screen.getByRole('button', { name });

	/** Moves focus through the named buttons in order. */
	const focusInTurn = (...names: string[]): void => names.forEach((name) => getButton(name).focus());

	it('returns focus to where it entered from', () => {
		render(<SampleRegion />);
		focusInTurn('Opener', 'Inside', 'Close');

		fireEvent.click(getButton('Close'));

		expect(getButton('Opener')).toHaveFocus();
	});

	it('keeps the first origin until focus is returned, then remembers a new one', () => {
		render(<SampleRegion />);
		focusInTurn('Opener', 'Inside', 'Other', 'Close');

		fireEvent.click(getButton('Close'));

		expect(getButton('Opener')).toHaveFocus();

		focusInTurn('Other', 'Close');
		fireEvent.click(getButton('Close'));

		expect(getButton('Other')).toHaveFocus();
	});

	it('moves focus to the main content when the origin is gone', () => {
		const { rerender } = render(<SampleRegion />);
		focusInTurn('Opener', 'Close');
		rerender(<SampleRegion openerShown={false} />);

		fireEvent.click(getButton('Close'));

		expect(screen.getByRole('main')).toHaveFocus();
	});

	it('never remembers an element inside the region', () => {
		render(<SampleRegion />);
		// Dispatched rather than focused, because jsdom names the page body as the origin of a first real focus.
		fireEvent.focus(getButton('Close'), { relatedTarget: getButton('Inside') });

		fireEvent.click(getButton('Close'));

		expect(screen.getByRole('main')).toHaveFocus();
	});

	it('moves focus to the main content when no origin is known', () => {
		render(<SampleRegion />);
		focusInTurn('Close');

		fireEvent.click(getButton('Close'));

		expect(screen.getByRole('main')).toHaveFocus();
	});
});
