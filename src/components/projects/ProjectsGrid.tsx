'use client';

import ProjectCard from '@components/projects/card/ProjectCard';
import { logAnalyticsEvent } from '@configs/firebase';
import projects from '@data/projects';
import { Button, Grid, Stack, Typography } from '@mui/material';
import { useConsent } from '@util/consent/useConsent';
import { ReactElement, useState } from 'react';

/** The project whose card is shown first while only featured projects are. */
const leadingProject = projects.find((project) => project.showcase);

/** Creates a grid of projects. */
export default function ProjectsGrid(): ReactElement {
	/** Whether to view all projects [true] or only featured projects [false, default] */
	const [viewMore, setViewMore] = useState(false);
	/** The visitor's consent; video previews play only with Embedded videos allowed. */
	const consent = useConsent();

	return (
		projects && (
			<Stack
				className='projects-grid'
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
					{projects.map((project) => (
						<ProjectCard
							key={project.id}
							leading={project === leadingProject}
							project={project}
							videoAllowed={Boolean(consent?.media)}
							visible={viewMore || Boolean(project.showcase)}
						/>
					))}
				</Grid>

				<Button
					aria-label={`${viewMore ? 'Show Less' : 'View More'} Projects`}
					onClick={() => {
						logAnalyticsEvent(`projects-view-more-${viewMore ? 'less' : 'more'}`, {
							name: `projects-view-more-${viewMore ? 'less' : 'more'}`,
							type: 'click',
						});
						setViewMore(!viewMore);

						const scrollToProjectsGrid = () => {
							const projectsGrid = document.getElementById('projects-grid');
							const projectsGridTitle = document.getElementById('projects-grid-title');

							if (!projectsGrid || !projectsGridTitle) {
								return;
							}

							// If the projects grid title is not in view, scroll to it.
							const { top, bottom } = projectsGridTitle.getBoundingClientRect();
							const isTitleInView = top >= 0 && bottom <= window.innerHeight;

							if (!isTitleInView) {
								projectsGrid.scrollIntoView({ behavior: 'smooth' });
							}
						};

						scrollToProjectsGrid();
					}}
					variant='contained'
				>
					{viewMore ? 'Show Less Projects' : 'View More Projects'}
				</Button>
			</Stack>
		)
	);
}
