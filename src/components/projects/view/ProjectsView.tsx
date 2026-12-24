'use client';

import { SECTION_IDS } from '@constants/routes';
import { Button, Grid, Stack, Typography } from '@mui/material';
import { focusRing, sectionTitleSx } from '@styles/tokens';
import { logInteraction } from '@util/logInteraction';
import { type ReactElement, type ReactNode, useState } from 'react';

interface ProjectsViewProps {
	/** The project cards, which read the grid's `data-view` attribute to hide themselves while only featured ones show. */
	children: ReactNode;
}

/** ID of the section's heading, which names the section. */
const TITLE_ID = 'projects-grid-title';

/** Scrolls to the projects grid when its title is out of view. */
function scrollToProjectsGrid(): void {
	const projectsGrid = document.getElementById(SECTION_IDS.projects);
	const projectsGridTitle = document.getElementById(TITLE_ID);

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
			aria-labelledby={TITLE_ID}
			className='projects-grid'
			component='section'
			direction='column'
			id={SECTION_IDS.projects}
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
			<Typography className='projects-grid-title' id={TITLE_ID} sx={sectionTitleSx} variant='h2'>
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
					logInteraction(`projects-view-more-${viewMore ? 'less' : 'more'}`, 'click');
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
