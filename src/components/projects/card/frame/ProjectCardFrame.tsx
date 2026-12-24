'use client';

import { NEW_TAB_PROPS } from '@constants/index';
import { Card, CardMedia, Grid } from '@mui/material';
import { useConsentTo } from '@util/consent/useConsent';
import { logInteraction } from '@util/logInteraction';
import { useVideoPreview } from '@util/useVideoPreview';
import Link from 'next/link';
import type { CSSProperties, ReactElement, ReactNode } from 'react';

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
	const videoAllowed = useConsentTo('media');
	const { onMouseEnter, previewURL, ...previewHandlers } = useVideoPreview(videoAllowed ? youtubeURL : undefined);

	return (
		<Grid
			{...previewHandlers}
			onMouseEnter={() => {
				onMouseEnter();
				logInteraction(`project-${id}`, 'hover');
			}}
			sx={{
				alignItems: 'center',
				display: 'flex',
				flexDirection: 'column',
				height: '100%',
				justifyContent: 'flex-start',
				margin: '1rem 0 auto',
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
					logInteraction(`project-${id}`, 'click');
				}}
				prefetch
				style={{
					// The card inherits this radius, so the focus ring follows its corners.
					borderRadius: '16px',
					display: 'flex',
					height: '100%',
					width: '100%',
				}}
				{...NEW_TAB_PROPS}
			>
				<Card
					sx={{
						aspectRatio: '4/3',
						backgroundColor: 'color-mix(in srgb, var(--project-color) 12.5%, transparent)',
						border: '1px solid color-mix(in srgb, var(--project-color) 12.5%, transparent)',
						borderRadius: 'inherit',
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
					{previewURL && (
						<CardMedia
							allow='autoplay; encrypted-media'
							aria-label={`YouTube video for ${name}`}
							component='iframe'
							data-testid={`project-${id}-video`}
							loading='lazy'
							src={previewURL}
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
