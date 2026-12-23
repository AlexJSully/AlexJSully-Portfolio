import ProjectCard from '@components/projects/card/ProjectCard';
import ProjectsView from '@components/projects/view/ProjectsView';
import projects from '@data/projects';
import type { ReactElement } from 'react';

/** Props of the projects grid. */
interface ProjectsGridProps {
	/** Each project's thumbnail width over its height, keyed by project ID. */
	thumbnailRatios: Record<string, number>;
}

/** The project whose card is shown first while only featured projects are. */
const leadingProject = projects.find((project) => project.showcase);

/** Renders a card for every project, inside the view that shows or hides the ones that are not featured. */
export default function ProjectsGrid({ thumbnailRatios }: Readonly<ProjectsGridProps>): ReactElement {
	return (
		<ProjectsView>
			{projects.map((project) => (
				<ProjectCard
					key={project.id}
					leading={project === leadingProject}
					project={project}
					thumbnailRatio={thumbnailRatios[project.id]}
				/>
			))}
		</ProjectsView>
	);
}
