import { DELAYS } from '@constants/index';
import type { Projects } from '@data/projects';
import { act, fireEvent, render, screen } from '@testing-library/react';
import ProjectCard from './ProjectCard';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

const project: Projects = {
	color: '#123456',
	id: 'sample',
	name: 'Sample',
	title: 'Developer',
	url: 'https://example.com/',
	urls: [],
	youtubeURL: 'https://www.youtube-nocookie.com/embed/sample?mute=1',
};

/** Advances the fake clock inside `act`, so the state updates its timers make are flushed. */
function advance(ms: number): void {
	act(() => {
		jest.advanceTimersByTime(ms);
	});
}

describe('ProjectCard', () => {
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;

	const getCard = (): HTMLElement => screen.getByTestId('project-sample-grid');
	const getThumbnail = (): HTMLElement => screen.getByRole('img', { name: 'Thumbnail image for Sample' });
	const queryVideo = (): HTMLElement | null => screen.queryByLabelText('YouTube video for Sample');

	beforeEach(() => {
		jest.clearAllMocks();
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('plays the video only while the card stays hovered past the delay', () => {
		render(<ProjectCard project={project} videoAllowed visible />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO - 1);

		expect(queryVideo()).not.toBeInTheDocument();

		advance(1);

		expect(queryVideo()).toBeInTheDocument();

		fireEvent.mouseLeave(getCard());

		expect(queryVideo()).not.toBeInTheDocument();
		expect(getThumbnail()).toBeInTheDocument();
	});

	it('lays the video over the thumbnail, so the element under the pointer is never removed', () => {
		render(<ProjectCard project={project} videoAllowed visible />);
		const thumbnail = getThumbnail();

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).toBeInTheDocument();
		expect(thumbnail).toBeInTheDocument();
	});

	it('plays no video when the pointer leaves before the delay', () => {
		render(<ProjectCard project={project} videoAllowed visible />);

		fireEvent.mouseEnter(getCard());
		fireEvent.mouseLeave(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('restarts the wait on every scroll, so no video loads while the page is moving', () => {
		render(<ProjectCard project={project} videoAllowed visible />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO - 1);
		fireEvent.scroll(window);
		advance(DELAYS.PROJECT_HOVER_VIDEO - 1);

		expect(queryVideo()).not.toBeInTheDocument();

		advance(1);

		expect(queryVideo()).toBeInTheDocument();
	});

	it('plays no video when the page scrolls after the pointer has left', () => {
		render(<ProjectCard project={project} videoAllowed visible />);

		fireEvent.mouseEnter(getCard());
		fireEvent.mouseLeave(getCard());
		fireEvent.scroll(window);
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('keeps the thumbnail on hover while the video is not allowed', () => {
		render(<ProjectCard project={project} videoAllowed={false} visible />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
		expect(getThumbnail()).toBeInTheDocument();
	});

	it.each([
		{ reason: 'videos are not allowed', videoAllowed: false, youtubeURL: project.youtubeURL },
		{ reason: 'the project has no video', videoAllowed: true, youtubeURL: undefined },
	])('starts no wait on hover when $reason', ({ videoAllowed, youtubeURL }) => {
		render(<ProjectCard project={{ ...project, youtubeURL }} videoAllowed={videoAllowed} visible />);

		fireEvent.mouseEnter(getCard());
		fireEvent.scroll(window);

		expect(jest.getTimerCount()).toBe(0);
	});

	it('logs a hover to analytics', () => {
		render(<ProjectCard project={project} videoAllowed visible />);

		fireEvent.mouseEnter(getCard());

		expect(mockLogAnalyticsEvent).toHaveBeenCalledTimes(1);
		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('project-sample', { name: 'project-sample', type: 'hover' });
	});

	it('leaves no pending timers when unmounted while hovered', () => {
		const { unmount } = render(<ProjectCard project={project} videoAllowed visible />);
		fireEvent.mouseEnter(getCard());

		unmount();

		expect(jest.getTimerCount()).toBe(0);

		fireEvent.scroll(window);

		expect(jest.getTimerCount()).toBe(0);
	});

	it('stays in the page but out of sight when not visible', () => {
		render(<ProjectCard project={project} videoAllowed visible={false} />);

		expect(getCard()).not.toBeVisible();
	});

	it('loads the thumbnail at once and ahead of other images only on the leading card', () => {
		const { rerender } = render(<ProjectCard leading project={project} videoAllowed visible />);

		expect(getThumbnail()).toHaveAttribute('loading', 'eager');
		expect(getThumbnail()).toHaveAttribute('fetchpriority', 'high');

		rerender(<ProjectCard project={project} videoAllowed visible />);

		expect(getThumbnail()).toHaveAttribute('loading', 'lazy');
		expect(getThumbnail()).not.toHaveAttribute('fetchpriority');
	});

	it('serves the thumbnail through the image optimizer in several widths', () => {
		render(<ProjectCard project={project} videoAllowed visible />);

		// The optimizer takes the original's path as a query parameter.
		const original = encodeURIComponent('/images/projects/sample/thumbnail.webp');

		expect(getThumbnail()).toHaveAttribute('src', expect.stringContaining(`/_next/image?url=${original}`));
		expect(getThumbnail()).toHaveAttribute('srcset', expect.stringMatching(/ 640w,.* 1920w/));
	});

	it.each([
		{ expected: 'cover', objectFit: undefined },
		{ expected: 'contain', objectFit: 'contain' as const },
	])('fits the thumbnail with "$expected" when the project asks for $objectFit', ({ expected, objectFit }) => {
		render(<ProjectCard project={{ ...project, objectFit }} videoAllowed visible />);

		expect(getThumbnail()).toHaveStyle({ objectFit: expected });
	});
});
