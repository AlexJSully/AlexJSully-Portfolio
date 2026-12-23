'use client';

import { logAnalyticsEvent } from '@configs/firebase';
import { DELAYS } from '@constants/index';
import { Card, CardMedia, Grid } from '@mui/material';
import { readConsent, subscribeConsent } from '@util/consent/consentStore';
import { isNetworkFast } from '@util/isNetworkFast';
import { debounce } from 'lodash';
import Link from 'next/link';
import {
	type CSSProperties,
	type FocusEvent,
	type ReactElement,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';

interface ProjectCardFrameProps {
	/** The card's content below the thumbnail. */
	children: ReactNode;
	/** The project's colour, which tints the card through the `--project-color` CSS property. */
	color: string;
	/** The project's ID, which names its analytics events. */
	id: string;
	/** The project's name. */
	name: string;
	/** Whether the project is featured; a card that is not is hidden while its grid's `data-view` is `featured`. */
	showcase: boolean;
	/** The rendered thumbnail, which the video covers. */
	thumbnail: ReactNode;
	/** The URL the thumbnail opens in a new tab. */
	url: string;
	/** The embed URL of the project's video, if it has one. */
	youtubeURL?: string;
}

/** Returns whether a video may play on load: the network is fast and the visitor does not prefer reduced motion. */
function canAutoplay(): boolean {
	return isNetworkFast() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Returns the embed URL, playing on load only where the video may autoplay. */
function getYouTubeURL(url: string): string {
	return canAutoplay() ? `${url}&autoplay=1` : url;
}

/**
 * Renders the interactive shell of a project's card: its layout, the link around its thumbnail, and the video that covers
 * the thumbnail after a hover or keyboard focus, once the visitor allows Embedded videos. Escape closes the video.
 *
 * Takes the thumbnail and content as rendered elements, so showing the video does not re-render them.
 */
export default function ProjectCardFrame({
	children,
	color,
	id,
	name,
	showcase,
	thumbnail,
	url,
	youtubeURL,
}: Readonly<ProjectCardFrameProps>): ReactElement {
	// Only the Embedded videos choice matters here, so other consent changes do not re-render every card.
	const videoAllowed = useSyncExternalStore(
		subscribeConsent,
		() => readConsent()?.media === true,
		() => false,
	);
	/** The video the card shows, if the project has one and the visitor allows it */
	const videoURL = videoAllowed ? youtubeURL : undefined;
	/** Whether the card has been hovered or focused long enough to show its video */
	const [previewing, setPreviewing] = useState(false);
	/** Whether the pointer is over the card */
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

	/** Returns the card to its thumbnail, whether its video is pending or showing */
	const stopPreview = useCallback(() => {
		stopWaiting();
		setPreviewing(false);
	}, [stopWaiting]);

	const handleMouseEnter = () => {
		hoveredRef.current = true;
		startWaiting();

		logAnalyticsEvent(`project-${id}`, {
			name: `project-${id}`,
			type: 'hover',
		});
	};

	const handleMouseLeave = () => {
		hoveredRef.current = false;
		stopPreview();
	};

	const handleFocus = ({ currentTarget, relatedTarget, target }: FocusEvent<HTMLElement>) => {
		// Focus moving within the card does not count, so a video closed with Escape stays closed.
		const entersCard = !currentTarget.contains(relatedTarget);

		// The keyboard cannot reach the player to start a video that does not autoplay.
		if (entersCard && target.matches(':focus-visible') && canAutoplay()) {
			startWaiting();
		}
	};

	const handleBlur = ({ currentTarget }: FocusEvent<HTMLElement>) => {
		// Read once focus has settled, because focus entering the video's frame reports no related target.
		setTimeout(() => {
			if (!hoveredRef.current && !currentTarget.contains(document.activeElement)) {
				stopPreview();
			}
		});
	};

	// Stop waiting on unmount
	useEffect(() => stopWaiting, [stopWaiting]);

	// Escape closes the video wherever focus is, since a hover moves none into the card.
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

	return (
		<Grid
			onBlur={handleBlur}
			onFocus={handleFocus}
			onMouseEnter={handleMouseEnter}
			onMouseLeave={handleMouseLeave}
			sx={{
				alignItems: 'center',
				display: 'flex',
				flexDirection: 'column',
				height: '100%',
				justifyContent: 'flex-start',
				margin: '1rem auto auto',
				padding: '10px',
				transition: 'all 0.5s ease-in-out',
				width: '100%',
				'[data-view="featured"] > &[data-showcase="false"]': { display: 'none' },
			}}
			data-showcase={showcase}
			data-testid={`project-${id}-grid`}
			style={{ '--project-color': color } as CSSProperties}
			size={{
				lg: 4,
				md: 4,
				sm: 6,
				xl: 3,
				xs: 12,
				xxl: 2,
			}}
		>
			<Link
				aria-label={`Project: ${name}`}
				href={url}
				onClick={() => {
					logAnalyticsEvent(`project-${id}`, {
						name: `project-${id}`,
						type: 'click',
					});
				}}
				prefetch
				rel='noopener noreferrer'
				style={{
					display: 'flex',
					height: '100%',
					width: '100%',
				}}
				target='_blank'
			>
				<Card
					sx={{
						aspectRatio: '4/3',
						backgroundColor: 'color-mix(in srgb, var(--project-color) 12.5%, transparent)',
						border: '1px solid color-mix(in srgb, var(--project-color) 12.5%, transparent)',
						borderRadius: '16px',
						height: '100%',
						position: 'relative',
						transition: 'all 0.5s ease',
						width: '100%',
						'&:hover': {
							backgroundColor: 'color-mix(in srgb, var(--project-color) 25%, transparent)',
							border: '1px solid var(--project-color)',
							transform: 'scale(1.05)',
						},
					}}
				>
					{thumbnail}

					{/* Covers the thumbnail, because removing the element under the pointer can lose the `mouseleave` that stops the video. */}
					{previewing && videoURL && (
						<CardMedia
							allow='autoplay; encrypted-media'
							aria-label={`YouTube video for ${name}`}
							component='iframe'
							data-testid={`project-${id}-video`}
							loading='lazy'
							src={getYouTubeURL(videoURL)}
							sx={{
								height: '100%',
								inset: 0,
								objectFit: 'cover',
								position: 'absolute',
								width: '100%',
							}}
							// Keeps the keyboard out of the player, whose key presses, Escape among them, never reach this page.
							tabIndex={-1}
						/>
					)}
				</Card>
			</Link>

			{children}
		</Grid>
	);
}
