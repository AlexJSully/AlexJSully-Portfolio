import type { Projects } from '@data/projects';
import { render, screen } from '@testing-library/react';
import ProjectCard from './ProjectCard';

const project: Projects = {
	color: '#123456',
	id: 'sample',
	name: 'Sample',
	title: 'Developer',
	url: 'https://example.com/',
	urls: [],
};

describe('ProjectCard', () => {
	const getThumbnail = (): HTMLElement => screen.getByRole('img', { name: 'Thumbnail image for Sample' });

	it('loads the thumbnail at once and ahead of other images only on the leading card', () => {
		const { rerender } = render(<ProjectCard leading project={project} />);

		expect(getThumbnail()).toHaveAttribute('loading', 'eager');
		expect(getThumbnail()).toHaveAttribute('fetchpriority', 'high');

		rerender(<ProjectCard project={project} />);

		expect(getThumbnail()).toHaveAttribute('loading', 'lazy');
		expect(getThumbnail()).not.toHaveAttribute('fetchpriority');
	});

	it('serves the thumbnail through the image optimizer in several widths', () => {
		render(<ProjectCard project={project} />);

		// The optimizer takes the original's path as a query parameter.
		const original = encodeURIComponent('/images/projects/sample/thumbnail.webp');

		expect(getThumbnail()).toHaveAttribute('src', expect.stringContaining(`/_next/image?url=${original}`));
		expect(getThumbnail()).toHaveAttribute('srcset', expect.stringMatching(/ 640w,.* 1920w/));
	});

	it.each([
		{ expected: 'cover', objectFit: undefined },
		{ expected: 'contain', objectFit: 'contain' as const },
	])('fits the thumbnail with "$expected" when the project asks for $objectFit', ({ expected, objectFit }) => {
		render(<ProjectCard project={{ ...project, objectFit }} />);

		expect(getThumbnail()).toHaveStyle({ objectFit: expected });
	});

	it('links the name to the project and the employer to its own site', () => {
		render(<ProjectCard project={{ ...project, employer: 'Acme', employerURL: 'https://acme.example/' }} />);

		expect(screen.getByRole('link', { name: 'Project name: Sample' })).toHaveAttribute('href', project.url);
		expect(screen.getByRole('link', { name: 'Employer: Acme' })).toHaveAttribute('href', 'https://acme.example/');
	});

	it('heads the card with the project name, one level below the projects heading', () => {
		render(<ProjectCard project={project} />);

		expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Sample');
	});

	it('names no employer when the project has none', () => {
		render(<ProjectCard project={project} />);

		expect(screen.getByText('Developer')).toBeInTheDocument();
		expect(screen.queryByRole('link', { name: /^Employer:/ })).not.toBeInTheDocument();
	});
});
