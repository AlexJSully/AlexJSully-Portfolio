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
		const { rerender } = render(<ProjectCard leading project={project} thumbnailRatio={1} />);

		expect(getThumbnail()).toHaveAttribute('loading', 'eager');
		expect(getThumbnail()).toHaveAttribute('fetchpriority', 'high');

		rerender(<ProjectCard project={project} thumbnailRatio={1} />);

		expect(getThumbnail()).toHaveAttribute('loading', 'lazy');
		expect(getThumbnail()).not.toHaveAttribute('fetchpriority');
	});

	it('serves the thumbnail through the image optimizer in several widths', () => {
		render(<ProjectCard project={project} thumbnailRatio={1} />);

		// The optimizer takes the original's path as a query parameter.
		const original = encodeURIComponent('/images/projects/sample/thumbnail.webp');

		expect(getThumbnail()).toHaveAttribute('src', expect.stringContaining(`/_next/image?url=${original}`));
		expect(getThumbnail()).toHaveAttribute('srcset', expect.stringMatching(/ 640w,.* 1920w/));
	});

	it.each([
		{ expected: 'cover', objectFit: undefined },
		{ expected: 'contain', objectFit: 'contain' as const },
	])('fits the thumbnail with "$expected" when the project asks for $objectFit', ({ expected, objectFit }) => {
		render(<ProjectCard project={{ ...project, objectFit }} thumbnailRatio={1} />);

		expect(getThumbnail()).toHaveStyle({ objectFit: expected });
	});

	it.each([
		{ expected: '24vw', objectFit: undefined, reason: 'a square one fills the card at the card width', ratio: 1 },
		{ expected: '36vw', objectFit: undefined, reason: 'a wide one is scaled up and cropped', ratio: 2 },
		{ expected: '24vw', objectFit: 'contain' as const, reason: 'a contained one is never scaled up', ratio: 2 },
	])('asks for a thumbnail $expected wide, because $reason', ({ expected, objectFit, ratio }) => {
		render(<ProjectCard project={{ ...project, objectFit }} thumbnailRatio={ratio} />);

		expect(getThumbnail()).toHaveAttribute('sizes', expect.stringContaining(`(min-width: 900px) ${expected},`));
	});

	it('asks for a fixed width from 1920 pixels, where the grid stops growing with the screen', () => {
		render(<ProjectCard project={project} thumbnailRatio={1} />);

		expect(getThumbnail()).toHaveAttribute('sizes', expect.stringContaining('(min-width: 1920px) 338px,'));
	});

	it('links the name to the project and the employer to its own site', () => {
		render(
			<ProjectCard
				project={{ ...project, employer: { name: 'Acme', url: 'https://acme.example/' } }}
				thumbnailRatio={1}
			/>,
		);

		expect(screen.getByRole('link', { name: 'Project name: Sample' })).toHaveAttribute('href', project.url);
		expect(screen.getByRole('link', { name: 'Employer: Acme' })).toHaveAttribute('href', 'https://acme.example/');
	});

	it('heads the card with the project name, one level below the projects heading', () => {
		render(<ProjectCard project={project} thumbnailRatio={1} />);

		expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Sample');
	});

	it('centres the lines of a name that wraps', () => {
		render(<ProjectCard project={project} thumbnailRatio={1} />);

		expect(screen.getByRole('heading', { level: 3 })).toHaveStyle({ textAlign: 'center' });
	});

	it('names no employer when the project has none', () => {
		render(<ProjectCard project={project} thumbnailRatio={1} />);

		expect(screen.getByText('Developer')).toBeInTheDocument();
		expect(screen.queryByRole('link', { name: /^Employer:/ })).not.toBeInTheDocument();
	});
});
