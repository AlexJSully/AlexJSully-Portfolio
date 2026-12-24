import { logInteraction } from './logInteraction';

// This repository's wrapper around the Firebase SDK, so the test does not send live analytics.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

describe('logInteraction', () => {
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;

	beforeEach(() => {
		jest.clearAllMocks();
	});

	it.each(['click', 'hover'] as const)('logs a %s with the event name among its parameters', (type) => {
		logInteraction('footer-email', type);

		expect(mockLogAnalyticsEvent).toHaveBeenCalledTimes(1);
		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('footer-email', { name: 'footer-email', type });
	});
});
