import { fireEvent, render, screen, within } from '@testing-library/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Navbar from './Navbar';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

// Mock Next.js usePathname (the app-router hook needs a value in jsdom)
jest.mock('next/navigation', () => ({
	usePathname: jest.fn(),
}));

// Framework behaviour the test renderer cannot supply: next/link prefetches only in a production build, so the real link
// is wrapped to record the props it receives.
jest.mock('next/link', () => {
	const { createElement } = jest.requireActual('react');
	const { default: ActualLink } = jest.requireActual('next/link');

	return { __esModule: true, default: jest.fn((props) => createElement(ActualLink, props)) };
});

/** Renders the navbar beside the page sections its links scroll to. */
function renderWithTargets() {
	render(
		<>
			<Navbar />
			<div id='content' />
			<div id='projects-grid' />
			<div id='publications' />
			<div id='socials' />
		</>,
	);
}

describe('Navbar', () => {
	const mockUsePathname = usePathname as jest.MockedFunction<typeof usePathname>;
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;
	const originalScrollIntoView = Element.prototype.scrollIntoView;
	const scrollIntoView = jest.fn();

	beforeEach(() => {
		jest.clearAllMocks();
		// scrollIntoView is a browser API jsdom omits
		Element.prototype.scrollIntoView = scrollIntoView;
	});

	afterEach(() => {
		Element.prototype.scrollIntoView = originalScrollIntoView;
	});

	it('renders the navigation links with their accessible names', () => {
		mockUsePathname.mockReturnValue('/');
		renderWithTargets();

		expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
		expect(screen.queryByRole('button')).not.toBeInTheDocument();
		expect(screen.getByText('Projects')).toBeInTheDocument();
		expect(screen.getByText('Publications')).toBeInTheDocument();
		expect(screen.getByAltText('Logo')).toBeInTheDocument();
	});

	it.each([
		{ label: 'Home', tooltip: 'Home' },
		{ label: 'See projects', tooltip: 'View projects' },
		{ label: 'See publications', tooltip: 'View publications' },
		{ label: 'See socials', tooltip: 'View socials' },
	])('describes the "$label" link with the tooltip "$tooltip"', ({ label, tooltip }) => {
		mockUsePathname.mockReturnValue('/');
		renderWithTargets();

		expect(screen.getByRole('link', { name: label })).toHaveAccessibleDescription(tooltip);
	});

	it('groups the links in a navigation landmark', () => {
		mockUsePathname.mockReturnValue('/');
		renderWithTargets();

		expect(within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link')).toHaveLength(4);
	});

	it.each([
		{ label: 'See projects', targetId: 'projects-grid' },
		{ label: 'See publications', targetId: 'publications' },
		{ label: 'See socials', targetId: 'socials' },
	])('moves focus to #$targetId when "$label" is clicked on the homepage', ({ label, targetId }) => {
		mockUsePathname.mockReturnValue('/');
		renderWithTargets();

		fireEvent.click(screen.getByRole('link', { name: label }));

		expect(document.getElementById(targetId)).toHaveFocus();
	});

	it.each([
		{ label: 'Home', event: 'navbar_home', targetId: 'content' },
		{ label: 'See projects', event: 'navbar_projects', targetId: 'projects-grid' },
		{ label: 'See publications', event: 'navbar_publications', targetId: 'publications' },
		{ label: 'See socials', event: 'navbar_socials', targetId: 'socials' },
	])(
		'logs $event and scrolls to #$targetId when "$label" is clicked on the homepage',
		({ label, event, targetId }) => {
			mockUsePathname.mockReturnValue('/');
			renderWithTargets();

			fireEvent.click(screen.getByRole('link', { name: label }));

			expect(mockLogAnalyticsEvent).toHaveBeenCalledWith(event, { name: event, type: 'click' });
			expect(scrollIntoView).toHaveBeenCalledTimes(1);
			// Without a behaviour of its own, the scroll follows the stylesheet, which drops smooth scrolling for reduced motion.
			expect(scrollIntoView).toHaveBeenCalledWith();
			expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById(targetId));
		},
	);

	it.each([{ label: 'Home' }, { label: 'See projects' }, { label: 'See publications' }, { label: 'See socials' }])(
		'leaves a modified click on "$label" to the browser, so it can open a new tab',
		({ label }) => {
			mockUsePathname.mockReturnValue('/');
			renderWithTargets();

			const notPrevented = fireEvent.click(screen.getByRole('link', { name: label }), { metaKey: true });

			expect(notPrevented).toBe(true);
			expect(scrollIntoView).not.toHaveBeenCalled();
		},
	);

	it.each([
		{ expected: false, pathname: '/', reason: 'the page is already loaded' },
		{ expected: true, pathname: '/other-page', reason: 'the links lead to another page' },
	])('sets prefetching to $expected on $pathname, where $reason', ({ expected, pathname }) => {
		mockUsePathname.mockReturnValue(pathname);
		renderWithTargets();

		const prefetching = jest.mocked(Link).mock.calls.map(([{ href, prefetch }]) => [href, prefetch !== false]);

		expect(Object.fromEntries(prefetching)).toEqual({
			'/': expected,
			'/#projects-grid': expected,
			'/#publications': expected,
			'/#socials': expected,
		});
	});

	it('logs the click without scrolling when not on the homepage', () => {
		mockUsePathname.mockReturnValue('/other-page');
		renderWithTargets();

		fireEvent.click(screen.getByRole('link', { name: 'Home' }));

		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('navbar_home', {
			name: 'navbar_home',
			type: 'click',
		});
		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});
