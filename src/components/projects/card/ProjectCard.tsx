'use client';

import LinkIcon from '@components/link-icon/LinkIcon';
import { logAnalyticsEvent } from '@configs/firebase';
import { DELAYS } from '@constants/index';
import type { Projects } from '@data/projects';
import { Box, Button, Card, CardMedia, Grid, Tooltip, Typography } from '@mui/material';
import { colors, visuallyHiddenSx } from '@styles/tokens';
import { isNetworkFast } from '@util/isNetworkFast';
import { debounce } from 'lodash';
import Image from 'next/image';
import Link from 'next/link';
import { type CSSProperties, type ReactElement, memo, useCallback, useEffect, useState } from 'react';

/** Props of the project card. */
interface ProjectCardProps {
	/** Whether this is the first card shown, whose thumbnail is the largest thing a phone paints on load. */
	leading?: boolean;
	/** The project to show. */
	project: Projects;
	/** Whether the card is laid out; a hidden card stays in the page with `display: none`. */
	visible: boolean;
	/** Whether the visitor's consent lets the hover video play. */
	videoAllowed: boolean;
}

/**
 * Thumbnail width at each of the grid's breakpoints: one and a half times the card's own width, because a thumbnail wider
 * than the card's 4:3 frame is scaled up to fill it and then cropped.
 */
const THUMBNAIL_SIZES =
	'(min-width: 2560px) 543px, (min-width: 1536px) 27vw, (min-width: 900px) 36vw, (min-width: 600px) 53vw, 130vw';

/** Returns the embed URL, playing on load only where the network is fast. */
function getYouTubeURL(url: string): string {
	return isNetworkFast() ? `${url}&autoplay=1` : url;
}

/**
 * Renders one project's card: its thumbnail, covered by its video after a hover, then its name, role, and links.
 *
 * Memoized, so hovering one card or showing the hidden ones leaves every unaffected card alone.
 */
function ProjectCard({ leading = false, project, visible, videoAllowed }: Readonly<ProjectCardProps>): ReactElement {
	/** The video a hover shows, if the project has one and the visitor allows it */
	const videoURL = videoAllowed ? project.youtubeURL : undefined;
	/** Whether the card has been hovered long enough to show its video */
	const [hovered, setHovered] = useState(false);
	/** Shows the video once neither a hover nor a scroll has called this for the delay */
	// Scrolling restarts the wait because starting the YouTube player freezes the page long enough for a scroll to jump.
	const [showVideoWhenStill] = useState(() => debounce(() => setHovered(true), DELAYS.PROJECT_HOVER_VIDEO));

	/** Cancels a pending video and stops listening for scrolls */
	const stopWaiting = useCallback(() => {
		window.removeEventListener('scroll', showVideoWhenStill);
		showVideoWhenStill.cancel();
	}, [showVideoWhenStill]);

	const handleMouseEnter = () => {
		if (videoURL) {
			showVideoWhenStill();
			window.addEventListener('scroll', showVideoWhenStill, { passive: true });
		}

		logAnalyticsEvent(`project-${project.id}`, {
			name: `project-${project.id}`,
			type: 'hover',
		});
	};

	const handleMouseLeave = () => {
		stopWaiting();
		setHovered(false);
	};

	// Stop waiting on unmount
	useEffect(() => stopWaiting, [stopWaiting]);

	return (
		<Grid
			onMouseEnter={handleMouseEnter}
			onMouseLeave={handleMouseLeave}
			sx={{
				alignItems: 'center',
				display: visible ? 'flex' : 'none',
				flexDirection: 'column',
				height: '100%',
				justifyContent: 'flex-start',
				margin: '1rem auto auto',
				padding: '10px',
				transition: 'all 0.5s ease-in-out',
				width: '100%',
			}}
			data-testid={`project-${project.id}-grid`}
			style={{ '--project-color': project.color } as CSSProperties}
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
				aria-label={`Project: ${project.name}`}
				href={project.url}
				onClick={() => {
					logAnalyticsEvent(`project-${project.id}`, {
						name: `project-${project.id}`,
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
					<Image
						alt={`Thumbnail image for ${project.name}`}
						aria-label={`Thumbnail image for ${project.name}`}
						data-testid={`project-${project.id}-thumbnail`}
						fetchPriority={leading ? 'high' : undefined}
						height={480}
						loading={leading ? 'eager' : 'lazy'}
						sizes={THUMBNAIL_SIZES}
						src={`/images/projects/${project.id}/thumbnail.webp`}
						style={{
							display: 'block',
							height: '100%',
							objectFit: project.objectFit ?? 'cover',
							width: '100%',
						}}
						width={640}
					/>

					{/* Covers the thumbnail, because removing the element under the pointer can lose the `mouseleave` that stops the video. */}
					{hovered && videoURL && (
						<CardMedia
							allow='autoplay; encrypted-media'
							aria-label={`YouTube video for ${project.name}`}
							component='iframe'
							data-testid={`project-${project.id}-video`}
							loading='lazy'
							src={getYouTubeURL(videoURL)}
							sx={{
								height: '100%',
								inset: 0,
								objectFit: 'cover',
								position: 'absolute',
								width: '100%',
							}}
						/>
					)}
				</Card>
			</Link>

			<Link
				aria-label={`Project name: ${project.name}`}
				href={project.url}
				prefetch
				style={{
					color: 'inherit',
					textDecoration: 'none',
				}}
			>
				<Typography
					sx={{
						fontSize: 'clamp(1rem, 1.5vw, 1.5rem)',
						fontWeight: 700,
						marginTop: '1rem',
					}}
				>
					{project.name}
				</Typography>
			</Link>

			<Typography
				sx={{
					fontSize: 'clamp(1rem, 1.25vw, 1.25rem)',
					marginBottom: '1rem',
					textAlign: 'center',
				}}
			>
				{project.title}{' '}
				{project.employer ? (
					<>
						-{' '}
						<Link
							aria-label={`Employer: ${project.employer}`}
							href={project.employerURL || '/'}
							prefetch
							style={{
								color: 'inherit',
								textDecoration: 'none',
							}}
						>
							<LinkIcon href={project.employerURL || '/'} />
							{project.employer}
						</Link>
					</>
				) : null}
			</Typography>

			{project.urls && (
				<Grid
					container
					direction='row'
					spacing={2}
					sx={{
						alignItems: 'center',
						justifyContent: 'center',
					}}
				>
					{project.urls.map((url) => (
						<Grid key={`${url.text}-grid-item`}>
							<Tooltip arrow describeChild title={url.tooltip} enterDelay={500}>
								<Button
									component='a'
									href={url.url}
									onClick={() => {
										const eventName = `project-${project.id}-${url.text}`;

										logAnalyticsEvent(eventName, {
											name: eventName,
											type: 'click',
										});
									}}
									rel='noopener noreferrer'
									sx={{
										alignItems: 'center',
										backgroundColor: colors.raised,
										border: '1px solid color-mix(in srgb, var(--project-color) 14.5%, transparent)',
										color: colors.text,
										display: 'flex',
										fontWeight: 600,
										transition: 'all .2s ease-in-out',
										svg: {
											marginRight: '0.5rem',
										},
										'&:hover': {
											backgroundColor: colors.hover,
											border: '1px solid var(--project-color)',
											svg: {
												transform: 'scale(1.1)',
												transition: 'all .2s ease-in-out',
											},
										},
									}}
									target='_blank'
									variant='contained'
								>
									{url.icon({})} {url.text}
									{/* The project name gives the link its purpose out of context, after the visible label. */}
									<Box component='span' sx={visuallyHiddenSx}>{` (${project.name})`}</Box>
								</Button>
							</Tooltip>
						</Grid>
					))}
				</Grid>
			)}
		</Grid>
	);
}

export default memo(ProjectCard);
