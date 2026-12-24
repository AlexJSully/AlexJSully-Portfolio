import { DELAYS } from '@constants/index';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ACCEPT_ALL, ESSENTIAL_ONLY, saveConsent } from '@util/consent/consentStore';
import { type ComponentProps, Profiler, type ReactElement } from 'react';
import ProjectCardFrame from './ProjectCardFrame';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

const youtubeURL = 'https://www.youtube-nocookie.com/embed/sample?mute=1';

/** Renders the frame around a sample project's thumbnail and details, with any prop overridden. */
function SampleFrame(props: Partial<ComponentProps<typeof ProjectCardFrame>>): ReactElement {
	return (
		<ProjectCardFrame
			color='#123456'
			id='sample'
			name='Sample'
			showcase
			thumbnail={<img alt='Thumbnail image for Sample' src='/sample.webp' />}
			url='https://example.com/'
			youtubeURL={youtubeURL}
			{...props}
		>
			{props.children ?? <p>Sample details</p>}
		</ProjectCardFrame>
	);
}

/** Advances the fake clock inside `act`, so the state updates its timers make are flushed. */
function advance(ms: number): void {
	act(() => {
		jest.advanceTimersByTime(ms);
	});
}

/** Emulates a visitor who prefers reduced motion. */
function preferReducedMotion(): void {
	const matchMedia = window.matchMedia;
	jest.spyOn(window, 'matchMedia').mockImplementation((query) => ({
		...matchMedia(query),
		matches: query === '(prefers-reduced-motion: reduce)',
	}));
}

/** Emulates a visitor saving data, through `navigator.connection`, a browser API jsdom omits. */
function saveData(): void {
	Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } });
}

describe('ProjectCardFrame', () => {
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;

	const getCard = (): HTMLElement => screen.getByTestId('project-sample-grid');
	const getThumbnail = (): HTMLElement => screen.getByRole('img', { name: 'Thumbnail image for Sample' });
	const queryVideo = (): HTMLElement | null => screen.queryByLabelText('YouTube video for Sample');

	beforeEach(() => {
		jest.clearAllMocks();
		jest.useFakeTimers();
		saveConsent(ACCEPT_ALL);
	});

	afterEach(() => {
		Reflect.deleteProperty(navigator, 'connection');
		jest.restoreAllMocks();
		jest.useRealTimers();
	});

	it('plays the video only while the card stays hovered past the delay', () => {
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO - 1);

		expect(queryVideo()).not.toBeInTheDocument();

		advance(1);

		expect(queryVideo()).toBeInTheDocument();

		fireEvent.mouseLeave(getCard());

		expect(queryVideo()).not.toBeInTheDocument();
		expect(getThumbnail()).toBeInTheDocument();
	});

	it.each([
		{
			playback: 'with autoplay on a fast network',
			connection: { effectiveType: '4g' },
			src: `${youtubeURL}&autoplay=1`,
		},
		{ playback: 'without autoplay while saving data', connection: { saveData: true }, src: youtubeURL },
	])('loads the video $playback', ({ connection, src }) => {
		// navigator.connection is a browser API jsdom omits.
		Object.defineProperty(navigator, 'connection', { configurable: true, value: connection });
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).toHaveAttribute('src', src);
	});

	it('loads the video without autoplay for a visitor who prefers reduced motion', () => {
		preferReducedMotion();
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).toHaveAttribute('src', youtubeURL);
	});

	it('lays the video over the thumbnail, so the element under the pointer is never removed', () => {
		render(<SampleFrame />);
		const thumbnail = getThumbnail();

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).toBeInTheDocument();
		expect(thumbnail).toBeInTheDocument();
	});

	it('plays no video when the pointer leaves before the delay', () => {
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());
		fireEvent.mouseLeave(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('restarts the wait on every scroll, so no video loads while the page is moving', () => {
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO - 1);
		fireEvent.scroll(window);
		advance(DELAYS.PROJECT_HOVER_VIDEO - 1);

		expect(queryVideo()).not.toBeInTheDocument();

		advance(1);

		expect(queryVideo()).toBeInTheDocument();
	});

	it('ignores scrolls once the video shows', () => {
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);
		fireEvent.scroll(window);

		expect(queryVideo()).toBeInTheDocument();
		expect(jest.getTimerCount()).toBe(0);
	});

	it('plays no video when the page scrolls after the pointer has left', () => {
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());
		fireEvent.mouseLeave(getCard());
		fireEvent.scroll(window);
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('keeps the thumbnail on hover while the video is not allowed', () => {
		saveConsent(ESSENTIAL_ONLY);
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
		expect(getThumbnail()).toBeInTheDocument();
	});

	it.each([
		{ reason: 'videos are not allowed', consent: ESSENTIAL_ONLY, videoURL: youtubeURL },
		{ reason: 'the project has no video', consent: ACCEPT_ALL, videoURL: undefined },
	])('starts no wait on hover when $reason', ({ consent, videoURL }) => {
		saveConsent(consent);
		render(<SampleFrame youtubeURL={videoURL} />);

		fireEvent.mouseEnter(getCard());
		fireEvent.scroll(window);

		expect(jest.getTimerCount()).toBe(0);
	});

	it('plays the video while keyboard focus stays in the card past the delay', () => {
		render(
			<>
				<SampleFrame>
					<button type='button'>In the card</button>
				</SampleFrame>
				<button type='button'>After the card</button>
			</>,
		);

		act(() => screen.getByRole('link', { name: 'Project: Sample' }).focus());
		advance(DELAYS.PROJECT_HOVER_VIDEO - 1);

		expect(queryVideo()).not.toBeInTheDocument();

		advance(1);

		expect(queryVideo()).toBeInTheDocument();
		// Escape pressed inside the player would never reach the page.
		expect(queryVideo()).toHaveAttribute('tabindex', '-1');

		act(() => screen.getByRole('button', { name: 'In the card' }).focus());
		advance(0);

		expect(queryVideo()).toBeInTheDocument();

		act(() => screen.getByRole('button', { name: 'After the card' }).focus());
		advance(0);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it.each([
		{ reason: 'the visitor prefers reduced motion', arrange: preferReducedMotion },
		{ reason: 'the visitor is saving data', arrange: saveData },
	])('shows no video on keyboard focus when $reason, since the keyboard could not start it', ({ arrange }) => {
		arrange();
		render(<SampleFrame />);

		act(() => screen.getByRole('link', { name: 'Project: Sample' }).focus());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('keeps the video when focus leaves a card that is still hovered', () => {
		render(<SampleFrame />);
		const link = screen.getByRole('link', { name: 'Project: Sample' });
		fireEvent.mouseEnter(getCard());
		act(() => link.focus());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		act(() => link.blur());
		advance(0);

		expect(queryVideo()).toBeInTheDocument();

		fireEvent.mouseLeave(getCard());

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('plays no video when keyboard focus leaves before the delay', () => {
		render(<SampleFrame />);
		const link = screen.getByRole('link', { name: 'Project: Sample' });
		act(() => link.focus());
		advance(DELAYS.PROJECT_HOVER_VIDEO - 1);

		act(() => link.blur());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('closes the video when focus leaves a card the pointer has already left', () => {
		render(<SampleFrame />);
		const link = screen.getByRole('link', { name: 'Project: Sample' });
		fireEvent.mouseEnter(getCard());
		fireEvent.mouseLeave(getCard());
		act(() => link.focus());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).toBeInTheDocument();

		act(() => link.blur());
		advance(0);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('keeps the video when a blur names no next element but focus is still in the card', () => {
		render(<SampleFrame />);
		const link = screen.getByRole('link', { name: 'Project: Sample' });
		act(() => link.focus());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		fireEvent.blur(link);
		advance(0);

		expect(link).toHaveFocus();
		expect(queryVideo()).toBeInTheDocument();
	});

	it('stays closed after Escape while focus moves within the card', () => {
		render(
			<SampleFrame>
				<button type='button'>In the card</button>
			</SampleFrame>,
		);
		act(() => screen.getByRole('link', { name: 'Project: Sample' }).focus());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).toBeInTheDocument();

		fireEvent.keyDown(document.body, { key: 'Escape' });
		act(() => screen.getByRole('button', { name: 'In the card' }).focus());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('returns to the thumbnail on Escape, without moving the pointer', () => {
		render(<SampleFrame />);
		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		fireEvent.keyDown(document.body, { key: 'Escape' });

		expect(queryVideo()).not.toBeInTheDocument();
	});

	it('logs a hover to analytics', () => {
		render(<SampleFrame />);

		fireEvent.mouseEnter(getCard());

		expect(mockLogAnalyticsEvent).toHaveBeenCalledTimes(1);
		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('project-sample', { name: 'project-sample', type: 'hover' });
	});

	it('leaves no pending timers when unmounted while hovered', () => {
		const { unmount } = render(<SampleFrame />);
		fireEvent.mouseEnter(getCard());

		unmount();

		expect(jest.getTimerCount()).toBe(0);

		fireEvent.scroll(window);

		expect(jest.getTimerCount()).toBe(0);
	});

	it('links the thumbnail to the project and logs its clicks', () => {
		render(<SampleFrame />);
		const link = screen.getByRole('link', { name: 'Project: Sample' });

		expect(link).toHaveAttribute('href', 'https://example.com/');
		expect(link).toContainElement(getThumbnail());

		fireEvent.click(link);

		expect(mockLogAnalyticsEvent).toHaveBeenCalledTimes(1);
		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('project-sample', { name: 'project-sample', type: 'click' });
	});

	it('re-renders when the Embedded videos choice changes, and not when only another choice does', () => {
		saveConsent(ESSENTIAL_ONLY);
		const onRender = jest.fn();
		render(
			<Profiler id='frame' onRender={onRender}>
				<SampleFrame />
			</Profiler>,
		);
		onRender.mockClear();

		act(() => saveConsent({ ...ESSENTIAL_ONLY, analytics: true }));

		expect(onRender).not.toHaveBeenCalled();

		act(() => saveConsent(ACCEPT_ALL));

		expect(onRender).toHaveBeenCalledTimes(1);
	});

	it('stops the video when the visitor withdraws consent while it plays', () => {
		render(<SampleFrame />);
		fireEvent.mouseEnter(getCard());
		advance(DELAYS.PROJECT_HOVER_VIDEO);

		expect(queryVideo()).toBeInTheDocument();

		act(() => saveConsent(ESSENTIAL_ONLY));

		expect(queryVideo()).not.toBeInTheDocument();
	});
});
