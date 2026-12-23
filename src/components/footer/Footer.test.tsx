import profile from '@data/profile';
import socials from '@data/socials';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { closePanel, usePanelOpen } from '@util/panelState';
import Footer from './Footer';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

describe('Footer', () => {
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;

	// next/link observes each link it renders, and prefetches the ones that scroll into view.
	const observe = jest.spyOn(IntersectionObserver.prototype, 'observe');

	beforeEach(() => {
		jest.clearAllMocks();

		render(<Footer />);
	});

	afterAll(() => {
		jest.restoreAllMocks();
	});

	afterEach(() => {
		act(() => {
			closePanel('privacy');
			closePanel('cookie-settings');
		});
	});

	it('logs analytics when email button is clicked', () => {
		fireEvent.click(screen.getByRole('link', { name: 'Email me' }));

		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('footer-email', { name: 'footer-email', type: 'click' });
	});

	it('logs analytics when resume button is clicked', () => {
		fireEvent.click(screen.getByRole('link', { name: 'Resume' }));

		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('footer-resume', { name: 'footer-resume', type: 'click' });
	});

	it('logs analytics when GitHub button is clicked', () => {
		const link = screen.getByRole('link', { name: 'GitHub repository' });
		expect(link).toHaveAttribute('href', profile.sourceRepository);

		fireEvent.click(link);

		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('footer-open-source', {
			name: 'footer-open-source',
			type: 'click',
		});
	});

	it.each([
		{ social: 'LinkedIn', event: 'footer-linkedin' },
		{ social: 'GitHub', event: 'footer-github' },
		{ social: 'X', event: 'footer-x' },
		{ social: 'Bluesky', event: 'footer-bluesky' },
		{ social: 'Twitch', event: 'footer-twitch' },
		{ social: 'Masterpiece X', event: 'footer-masterpiece x' },
	])('logs "$event" when the $social social link is clicked', ({ social, event }) => {
		fireEvent.click(screen.getByRole('link', { name: social }));

		expect(mockLogAnalyticsEvent).toHaveBeenCalledTimes(1);
		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith(event, { name: event, type: 'click' });
	});

	it('is the #contact target that /contact redirects to', () => {
		expect(document.getElementById('contact')).toContainElement(screen.getByRole('link', { name: 'Email me' }));
	});

	it('links the email and resume buttons to the profile', () => {
		expect(screen.getByRole('link', { name: 'Email me' })).toHaveAttribute('href', `mailto:${profile.email}`);
		expect(screen.getByRole('link', { name: 'Resume' })).toHaveAttribute('href', profile.resumePath);
	});

	it('leaves the resume, a file rather than a page, out of prefetching', () => {
		expect(observe).toHaveBeenCalledWith(screen.getByRole('link', { name: 'GitHub repository' }));
		expect(observe).not.toHaveBeenCalledWith(screen.getByRole('link', { name: 'Resume' }));
	});

	it('gives every social link its own colour through one shared CSS class', () => {
		const links = socials.map(({ name }) => screen.getByRole('link', { name }));

		expect(new Set(links.map((link) => link.className)).size).toBe(1);
		expect(links.map((link) => link.style.getPropertyValue('--social-color'))).toEqual(
			socials.map(({ color }) => color),
		);
	});

	it('gives each link one tab stop, with no button nested inside it', () => {
		expect(screen.queryAllByRole('button')).toHaveLength(0);
	});

	it('links to the privacy and cookie policy dialog, opening it without changing the URL', () => {
		const { result } = renderHook(() => usePanelOpen('privacy'));
		const link = screen.getByRole('link', { name: 'Privacy & cookie policy' });
		expect(link).toHaveAttribute('href', '/#privacy');

		fireEvent.click(link);

		expect(result.current).toBe(true);
		expect(window.location.hash).toBe('');
	});

	it('reopens the consent settings from "Cookie settings"', () => {
		const { result } = renderHook(() => usePanelOpen('cookie-settings'));
		const link = screen.getByRole('link', { name: 'Cookie settings' });
		expect(link).toHaveAttribute('href', '/#cookie-settings');

		fireEvent.click(link);

		expect(result.current).toBe(true);
	});
});
