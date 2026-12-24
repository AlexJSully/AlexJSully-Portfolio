import { colors } from '@styles/tokens';
import { act, render, screen, waitFor } from '@testing-library/react';
import GlobalError from './global-error';

// This repository's wrapper around the Sentry SDK, so rendering does not send a live error report.
jest.mock('@configs/sentry', () => ({ captureError: jest.fn() }));

/** Whether a console error call is React's warning that the rendered `<html>` sits inside the test container. */
function isHtmlNestingWarning([format, element]: unknown[]): boolean {
	return typeof format === 'string' && format.includes('cannot be a child of') && element === '<html>';
}

describe('GlobalError', () => {
	const mockCaptureError = jest.requireMock('@configs/sentry').captureError;

	beforeEach(() => {
		jest.clearAllMocks();

		// Rendering a whole document inside the test container makes React warn that <html> cannot sit in a <div>.
		const originalError = console.error;
		jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
			if (!isHtmlNestingWarning(args)) {
				originalError(...args);
			}
		});
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('hands the error to the consent-gated Sentry wrapper', async () => {
		const error = new Error('root layout failed');

		render(<GlobalError error={error} />);

		await waitFor(() => {
			expect(mockCaptureError).toHaveBeenCalledWith(error);
		});
	});

	it('links back to the home page', () => {
		render(<GlobalError error={new Error('root layout failed')} />);

		expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/');
	});

	it('tells the reader what to do, without a style sheet that repaints the page', () => {
		const { container } = render(<GlobalError error={new Error('root layout failed')} />);

		expect(screen.getByText('The page could not load. Please try again.')).toBeInTheDocument();
		expect(container.querySelector('style')).not.toBeInTheDocument();
	});

	it('nests no heading inside another', () => {
		render(<GlobalError error={new Error('root layout failed')} />);

		screen.getAllByRole('heading').forEach((heading) => {
			expect(heading.parentElement?.closest('h1, h2, h3')).toBeNull();
		});
	});

	it('draws the site focus ring on the focused home link', async () => {
		render(<GlobalError error={new Error('root layout failed')} />);
		const link = screen.getByRole('link', { name: 'Go home' });

		// Async, because the link's ripple updates state after the focus event.
		await act(async () => link.focus());

		expect(link).toHaveStyle({ outlineColor: colors.link, outlineStyle: 'solid', outlineWidth: '2px' });
	});
});
