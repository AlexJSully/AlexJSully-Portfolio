'use client';

import { logAnalyticsEvent } from '@configs/firebase';
import { Button, Grid, Stack, Typography } from '@mui/material';
import { focusRing } from '@styles/tokens';
import { type ReactElement, type ReactNode, useState } from 'react';

interface ProjectsViewProps {
	/** The project cards, which read the grid's `data-view` attribute to hide themselves while only featured ones show. */
	children: ReactNode;
}

/** Scrolls to the projects grid when its title is out of view. */
function scrollToProjectsGrid(): void {
	const projectsGrid = document.getElementById('projects-grid');
	const projectsGridTitle = document.getElementById('projects-grid-title');

	if (!projectsGrid || !projectsGridTitle) {
		return;
	}

	const { top, bottom } = projectsGridTitle.getBoundingClientRect();
	const isTitleInView = top >= 0 && bottom <= window.innerHeight;

	if (!isTitleInView) {
		projectsGrid.scrollIntoView();
	}
}

/**
 * Lays out the project cards under their heading, with the button that switches between featured and all projects.
 *
 * States the view in the grid's `data-view` attribute rather than in a prop of each card, so switching re-renders no card.
 */
export default function ProjectsView({ children }: Readonly<ProjectsViewProps>): ReactElement {
	/** Whether to view all projects [true] or only featured projects [false, default] */
	const [viewMore, setViewMore] = useState(false);

	return (
		<Stack
			aria-labelledby='projects-grid-title'
			className='projects-grid'
			component='section'
			direction='column'
			id='projects-grid'
			sx={{
				alignItems: 'center',
				justifyContent: 'center',
				margin: 'auto',
				maxWidth: {
					xs: '1920px',
					xxl: '2560px',
				},
				zIndex: 1,
				// Drawn inside the section, which spans the viewport.
				'&:focus-visible': { ...focusRing, outlineOffset: '-2px' },
			}}
		>
			<Typography
				className='projects-grid-title'
				id='projects-grid-title'
				sx={{
					fontSize: 'clamp(1.5rem, 2.5vw, 2.5rem)',
				}}
				variant='h2'
			>
				{viewMore ? 'All' : 'Featured'} Projects
			</Typography>

			<Grid
				container
				data-view={viewMore ? 'all' : 'featured'}
				direction='row'
				sx={{
					alignItems: 'flex-start',
					justifyContent: 'center',
					margin: 'auto',
					marginBottom: '2rem',
					maxWidth: {
						sm: '75%',
						xs: '90%',
						xxl: '90%',
					},
					zIndex: 1,
				}}
			>
				{children}
			</Grid>

			<Button
				aria-label={`${viewMore ? 'Show Less' : 'View More'} Projects`}
				onClick={() => {
					logAnalyticsEvent(`projects-view-more-${viewMore ? 'less' : 'more'}`, {
						name: `projects-view-more-${viewMore ? 'less' : 'more'}`,
						type: 'click',
					});
					setViewMore(!viewMore);
					scrollToProjectsGrid();
				}}
				variant='contained'
			>
				{viewMore ? 'Show Less Projects' : 'View More Projects'}
			</Button>
		</Stack>
	);
}
