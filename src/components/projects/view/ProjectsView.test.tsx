import ProjectCardFrame from '@components/projects/card/frame/ProjectCardFrame';
import { fireEvent, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import ProjectsView from './ProjectsView';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

describe('ProjectsView', () => {
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;
	const scrollIntoView = jest.fn();
	const onCardsRender = jest.fn();

	beforeEach(() => {
		jest.clearAllMocks();
		// jsdom omits scrollIntoView.
		window.Element.prototype.scrollIntoView = scrollIntoView;

		render(
			<ProjectsView>
				<Profiler id='cards' onRender={onCardsRender}>
					{[true, false].map((showcase) => (
						<ProjectCardFrame
							key={String(showcase)}
							color='#123456'
							id={`sample-${showcase}`}
							name='Sample'
							showcase={showcase}
							thumbnail={null}
							url='https://example.com/'
						>
							{showcase ? 'Featured card' : 'Other card'}
						</ProjectCardFrame>
					))}
				</Profiler>
			</ProjectsView>,
		);
	});

	afterEach(() => {
		jest.restoreAllMocks();
		Reflect.deleteProperty(window.Element.prototype, 'scrollIntoView');
	});

	/** Places the heading at a distance from the top of the viewport; jsdom lays nothing out itself. */
	function placeTitleAt(top: number): void {
		jest.spyOn(screen.getByRole('heading'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 100, 40));
	}

	it('hides the cards that are not featured until every project is shown', () => {
		expect(screen.getByText('Featured card')).toBeVisible();
		expect(screen.getByText('Other card')).not.toBeVisible();

		fireEvent.click(screen.getByRole('button', { name: 'View more projects' }));

		expect(screen.getByRole('heading', { name: 'All Projects' })).toBeInTheDocument();
		expect(screen.getByText('Other card')).toBeVisible();

		fireEvent.click(screen.getByRole('button', { name: 'Show fewer projects' }));

		expect(screen.getByRole('heading', { name: 'Featured Projects' })).toBeInTheDocument();
		expect(screen.getByText('Other card')).not.toBeVisible();
	});

	it('is a region named by its heading', () => {
		expect(screen.getByRole('region', { name: 'Featured Projects' })).toHaveAttribute('id', 'projects-grid');
	});

	it('re-renders no card when the view switches', () => {
		onCardsRender.mockClear();

		fireEvent.click(screen.getByRole('button', { name: 'View more projects' }));

		expect(screen.getByRole('heading', { name: 'All Projects' })).toBeInTheDocument();
		expect(onCardsRender).not.toHaveBeenCalled();
	});

	it('logs each switch to analytics', () => {
		fireEvent.click(screen.getByRole('button', { name: 'View more projects' }));
		fireEvent.click(screen.getByRole('button', { name: 'Show fewer projects' }));

		expect(mockLogAnalyticsEvent.mock.calls).toEqual([
			['projects-view-more-more', { name: 'projects-view-more-more', type: 'click' }],
			['projects-view-more-less', { name: 'projects-view-more-less', type: 'click' }],
		]);
	});

	it('scrolls back to the grid when its title has left the viewport', () => {
		placeTitleAt(-500);

		fireEvent.click(screen.getByRole('button', { name: 'View more projects' }));

		expect(scrollIntoView).toHaveBeenCalledTimes(1);
		// Without a behaviour of its own, the scroll follows the stylesheet, which drops smooth scrolling for reduced motion.
		expect(scrollIntoView).toHaveBeenCalledWith();
		expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('projects-grid'));
	});

	it('leaves the page where it is when the title is in view', () => {
		placeTitleAt(100);

		fireEvent.click(screen.getByRole('button', { name: 'View more projects' }));

		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});
