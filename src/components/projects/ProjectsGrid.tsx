import ProjectCard from '@components/projects/card/ProjectCard';
import ProjectsView from '@components/projects/view/ProjectsView';
import projects from '@data/projects';
import type { ReactElement } from 'react';

/** The project whose card is shown first while only featured projects are. */
const leadingProject = projects.find((project) => project.showcase);

/** Renders a card for every project, inside the view that shows or hides the ones that are not featured. */
export default function ProjectsGrid(): ReactElement {
	return (
		<ProjectsView>
			{projects.map((project) => (
				<ProjectCard key={project.id} leading={project === leadingProject} project={project} />
			))}
		</ProjectsView>
	);
}
