import { fireEvent, render, screen } from '@testing-library/react';
import PublicationLink from './PublicationLink';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

describe('PublicationLink', () => {
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;

	beforeEach(() => {
		jest.clearAllMocks();
	});

	it("opens the publication's DOI page in a new tab", () => {
		render(<PublicationLink doi='10.1000/182'>Handbook</PublicationLink>);
		const link = screen.getByRole('link', { name: 'Handbook' });

		expect(link).toHaveAttribute('href', 'https://doi.org/10.1000/182');
		expect(link).toHaveAttribute('target', '_blank');
		expect(link).toHaveAttribute('rel', 'noopener noreferrer');
	});

	it('logs a click to analytics under the DOI', () => {
		render(<PublicationLink doi='10.1000/182'>Handbook</PublicationLink>);

		fireEvent.click(screen.getByRole('link', { name: 'Handbook' }));

		expect(mockLogAnalyticsEvent).toHaveBeenCalledTimes(1);
		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('publication-10.1000/182', {
			name: 'publication-10.1000/182',
			type: 'click',
		});
	});
});
