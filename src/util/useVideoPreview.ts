import { DELAYS, REDUCED_MOTION_QUERY } from '@constants/index';
import { isNetworkFast } from '@util/isNetworkFast';
import { debounce } from 'lodash';
import { type FocusEvent, useCallback, useEffect, useRef, useState } from 'react';

/** The video to show, and the handlers that decide when, for the element the preview belongs to. */
interface VideoPreview {
	/** The URL to embed while the video shows, or `undefined` while it does not. */
	previewURL: string | undefined;
	/** Closes the video once focus has left the element, unless the pointer is over it. */
	onBlur: (_event: FocusEvent<HTMLElement>) => void;
	/** Starts the wait for the video when keyboard focus enters the element, if the video may autoplay. */
	onFocus: (_event: FocusEvent<HTMLElement>) => void;
	/** Starts the wait for the video. */
	onMouseEnter: () => void;
	/** Closes the video, or stops the wait for it. */
	onMouseLeave: () => void;
}

/** Returns whether a video may play on load: the network is fast and the visitor does not prefer reduced motion. */
function canAutoplay(): boolean {
	return isNetworkFast() && !window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** Returns the embed URL, playing on load only where the video may autoplay. */
function getEmbedURL(videoURL: string): string {
	return canAutoplay() ? `${videoURL}&autoplay=1` : videoURL;
}

/**
 * Shows a video after a hover or keyboard focus has lasted `DELAYS.PROJECT_HOVER_VIDEO` without the page scrolling. The
 * video closes when the pointer leaves, when focus leaves an element that is not hovered, or on Escape.
 * @param videoURL The video's YouTube embed URL, which must already have a query string, or `undefined` when there is none
 */
export function useVideoPreview(videoURL: string | undefined): VideoPreview {
	/** Whether the element has been hovered or focused long enough to show its video */
	const [previewing, setPreviewing] = useState(false);
	/** Whether the pointer is over the element */
	const hoveredRef = useRef(false);
	/** Shows the video once no hover, focus, or scroll has called this for the delay */
	// Scrolling restarts the wait because starting the YouTube player freezes the page long enough for a scroll to jump.
	const [showVideoWhenStill] = useState(() => debounce(() => setPreviewing(true), DELAYS.PROJECT_HOVER_VIDEO));

	/** Cancels a pending video and stops listening for scrolls */
	const stopWaiting = useCallback(() => {
		window.removeEventListener('scroll', showVideoWhenStill);
		showVideoWhenStill.cancel();
	}, [showVideoWhenStill]);

	/** Starts the wait for the video, if there is one to show */
	const startWaiting = () => {
		if (videoURL && !previewing) {
			showVideoWhenStill();
			window.addEventListener('scroll', showVideoWhenStill, { passive: true });
		}
	};

	/** Closes the video, whether it is pending or showing */
	const stopPreview = useCallback(() => {
		stopWaiting();
		setPreviewing(false);
	}, [stopWaiting]);

	const onMouseEnter = () => {
		hoveredRef.current = true;
		startWaiting();
	};

	const onMouseLeave = () => {
		hoveredRef.current = false;
		stopPreview();
	};

	const onFocus = ({ currentTarget, relatedTarget, target }: FocusEvent<HTMLElement>) => {
		// Focus moving within the element does not count, so a video closed with Escape stays closed.
		const entersElement = !currentTarget.contains(relatedTarget);

		// The keyboard cannot reach the player to start a video that does not autoplay.
		if (entersElement && target.matches(':focus-visible') && canAutoplay()) {
			startWaiting();
		}
	};

	const onBlur = ({ currentTarget }: FocusEvent<HTMLElement>) => {
		// Read once focus has settled, because focus entering the video's frame reports no related target.
		setTimeout(() => {
			if (!hoveredRef.current && !currentTarget.contains(document.activeElement)) {
				stopPreview();
			}
		});
	};

	// Stop waiting on unmount
	useEffect(() => stopWaiting, [stopWaiting]);

	// Escape closes the video wherever focus is, since a hover moves none into the element.
	useEffect(() => {
		if (!previewing) {
			return undefined;
		}

		stopWaiting();

		const closeOnEscape = ({ key }: KeyboardEvent) => {
			if (key === 'Escape') {
				stopPreview();
			}
		};
		document.addEventListener('keydown', closeOnEscape);

		return () => document.removeEventListener('keydown', closeOnEscape);
	}, [previewing, stopPreview, stopWaiting]);

	return {
		previewURL: previewing && videoURL ? getEmbedURL(videoURL) : undefined,
		onBlur,
		onFocus,
		onMouseEnter,
		onMouseLeave,
	};
}
