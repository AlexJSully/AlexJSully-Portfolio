import { fireEvent, render, screen } from '@testing-library/react';
import ProjectLinkButton from './ProjectLinkButton';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

describe('ProjectLinkButton', () => {
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;

	const getLink = (): HTMLElement =>
		screen.getByRole('link', { name: 'GitHub (Sample)', description: 'View the source' });

	beforeEach(() => {
		jest.clearAllMocks();

		render(
			<ProjectLinkButton
				icon={<svg data-testid='icon' />}
				projectId='sample'
				projectName='Sample'
				text='GitHub'
				tooltip='View the source'
				url='https://example.com/source'
			/>,
		);
	});

	it('opens its URL in a new tab and shows the icon it is given', () => {
		expect(getLink()).toHaveAttribute('href', 'https://example.com/source');
		expect(getLink()).toHaveAttribute('target', '_blank');
		expect(getLink()).toContainElement(screen.getByTestId('icon'));
	});

	it('logs a click to analytics under the project and the label', () => {
		fireEvent.click(getLink());

		expect(mockLogAnalyticsEvent).toHaveBeenCalledTimes(1);
		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('project-sample-GitHub', {
			name: 'project-sample-GitHub',
			type: 'click',
		});
	});
});
