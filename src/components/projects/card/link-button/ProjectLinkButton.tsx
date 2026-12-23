'use client';

import { logAnalyticsEvent } from '@configs/firebase';
import { Box, Button, Tooltip } from '@mui/material';
import { colors, visuallyHiddenSx } from '@styles/tokens';
import type { ReactElement, ReactNode } from 'react';

interface ProjectLinkButtonProps {
	/** The rendered icon shown before the text. */
	icon: ReactNode;
	/** The project's ID, which names the click in analytics. */
	projectId: string;
	/** The project's name, added to the link's accessible name. */
	projectName: string;
	/** The visible label. */
	text: string;
	/** The tooltip, which also describes the link to assistive technology. */
	tooltip: string;
	/** The URL the link opens in a new tab. */
	url: string;
}

/**
 * Renders one of a project's links as a button with an icon and a tooltip, and logs its clicks to analytics.
 *
 * Reads its border colour from the `--project-color` CSS property its card sets.
 */
export default function ProjectLinkButton({
	icon,
	projectId,
	projectName,
	text,
	tooltip,
	url,
}: Readonly<ProjectLinkButtonProps>): ReactElement {
	return (
		<Tooltip arrow describeChild title={tooltip} enterDelay={500}>
			<Button
				component='a'
				href={url}
				onClick={() => {
					const eventName = `project-${projectId}-${text}`;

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
				{icon} {text}
				{/* The project name gives the link its purpose out of context, after the visible label. */}
				<Box component='span' sx={visuallyHiddenSx}>{` (${projectName})`}</Box>
			</Button>
		</Tooltip>
	);
}
