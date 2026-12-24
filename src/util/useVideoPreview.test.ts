import { DELAYS } from '@constants/index';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { useVideoPreview } from './useVideoPreview';

const videoURL = 'https://www.youtube-nocookie.com/embed/sample?mute=1';

/** Hovers and waits out the delay. */
function hoverPastDelay(preview: ReturnType<typeof useVideoPreview>): void {
	act(() => {
		preview.onMouseEnter();
		jest.advanceTimersByTime(DELAYS.PROJECT_HOVER_VIDEO);
	});
}

describe('useVideoPreview', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.runOnlyPendingTimers();
		jest.useRealTimers();
	});

	it('gives the video, playing on load, once the hover has lasted the delay', () => {
		const { result } = renderHook(() => useVideoPreview(videoURL));

		act(() => {
			result.current.onMouseEnter();
			jest.advanceTimersByTime(DELAYS.PROJECT_HOVER_VIDEO - 1);
		});

		expect(result.current.previewURL).toBeUndefined();

		act(() => {
			jest.advanceTimersByTime(1);
		});

		expect(result.current.previewURL).toBe(`${videoURL}&autoplay=1`);
	});

	it.each([
		{ cause: 'the pointer leaves', close: (preview: ReturnType<typeof useVideoPreview>) => preview.onMouseLeave() },
		{ cause: 'Escape is pressed', close: () => fireEvent.keyDown(document.body, { key: 'Escape' }) },
	])('withdraws the video when $cause', ({ close }) => {
		const { result } = renderHook(() => useVideoPreview(videoURL));
		hoverPastDelay(result.current);

		expect(result.current.previewURL).toBeDefined();

		act(() => {
			close(result.current);
		});

		expect(result.current.previewURL).toBeUndefined();
	});

	it('keeps the video when a key other than Escape is pressed', () => {
		const { result } = renderHook(() => useVideoPreview(videoURL));
		hoverPastDelay(result.current);

		fireEvent.keyDown(document.body, { key: 'Tab' });

		expect(result.current.previewURL).toBeDefined();
	});

	it('starts no wait when there is no video', () => {
		const { result } = renderHook(() => useVideoPreview(undefined));

		act(() => result.current.onMouseEnter());

		expect(jest.getTimerCount()).toBe(0);
	});
});
