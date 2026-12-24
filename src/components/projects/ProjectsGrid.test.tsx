import ThemeRegistry from '@components/ThemeRegistry';
import { DELAYS } from '@constants/index';
import projects from '@data/projects';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { ACCEPT_ALL, ESSENTIAL_ONLY, saveConsent } from '@util/consent/consentStore';
import sharp from 'sharp';
import ProjectsGrid from './ProjectsGrid';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

const showcaseProject = projects.find((candidate) => candidate.showcase);
const hiddenProject = projects.find((candidate) => !candidate.showcase);

if (!showcaseProject || !hiddenProject) {
	throw new Error('ProjectsGrid tests need one showcase project and one project behind View more projects.');
}

/** A ratio for every project, all square. */
const thumbnailRatios = Object.fromEntries(projects.map(({ id }) => [id, 1]));

describe('ProjectsGrid', () => {
	const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;

	/** The card link for a project, including one hidden behind View more projects. */
	const cardLink = (name: string): HTMLElement =>
		screen.getByRole('link', { name: `Project: ${name}`, hidden: true });

	beforeEach(() => {
		jest.clearAllMocks();

		render(<ProjectsGrid thumbnailRatios={thumbnailRatios} />);
	});

	it('renders the ProjectsGrid title', () => {
		const title = screen.getByRole('heading', { name: /Projects/i });

		expect(title).toBeInTheDocument();
	});

	it('shows showcase projects and hides the rest until View more projects is clicked', () => {
		expect(cardLink(showcaseProject.name)).toBeVisible();
		expect(cardLink(hiddenProject.name)).not.toBeVisible();
	});

	it('logs analytics when a project card is hovered', () => {
		fireEvent.mouseEnter(cardLink(showcaseProject.name));

		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith(`project-${showcaseProject.id}`, {
			name: `project-${showcaseProject.id}`,
			type: 'hover',
		});
	});

	it('logs analytics when a project card is clicked', () => {
		fireEvent.click(cardLink(showcaseProject.name));

		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith(`project-${showcaseProject.id}`, {
			name: `project-${showcaseProject.id}`,
			type: 'click',
		});
	});

	// Every URL link of every project, including those behind View more projects, such as eFP-Seq Browser's, whose
	// logo carries visible text of its own.
	const projectURLs = projects.flatMap(({ name, urls }) => (urls ?? []).map((url) => ({ project: name, ...url })));

	it.each(projectURLs)(
		'names the $project "$text" link by its visible text, then its project, and points it at its URL',
		({ project, text, tooltip, url }) => {
			// The name starts with the visible label, so a voice-control user can say what they see, and ends with the
			// project, so a screen-reader user can tell the links apart out of context.
			const link = screen.getByRole('link', { name: `${text} (${project})`, description: tooltip, hidden: true });

			expect(link).toHaveAttribute('href', url);
			// One focusable element per URL, rather than a link wrapped around a separate button.
			expect(within(link).queryByRole('button', { hidden: true })).not.toBeInTheDocument();
		},
	);

	it('toggles between every project and the featured ones', () => {
		fireEvent.click(screen.getByRole('button', { name: /view more projects/i }));

		expect(cardLink(hiddenProject.name)).toBeVisible();
		expect(screen.getByRole('heading', { name: /all projects/i })).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: /show fewer projects/i }));

		expect(cardLink(hiddenProject.name)).not.toBeVisible();
		expect(screen.getByRole('heading', { name: /featured projects/i })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /view more projects/i })).toBeInTheDocument();
	});
});

describe('ProjectsGrid page weight', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it("re-renders no card's content on hover, not even the hovered card's", () => {
		jest.useFakeTimers();
		saveConsent(ACCEPT_ALL);
		const [hovered, other] = projects.filter(({ showcase, youtubeURL }) => showcase && youtubeURL);
		// Every render of a card's content calls each of its link icons.
		const icons = [hovered, other].map(({ urls }) => jest.spyOn(urls[0], 'icon'));
		render(<ProjectsGrid thumbnailRatios={thumbnailRatios} />);
		icons.forEach((icon) => {
			expect(icon).toHaveBeenCalled();
			icon.mockClear();
		});

		fireEvent.mouseEnter(screen.getByRole('link', { name: `Project: ${hovered.name}` }));
		act(() => {
			jest.advanceTimersByTime(DELAYS.PROJECT_HOVER_VIDEO);
		});
		jest.useRealTimers();

		expect(screen.getByLabelText(`YouTube video for ${hovered.name}`)).toBeInTheDocument();
		icons.forEach((icon) => expect(icon).not.toHaveBeenCalled());
	});

	it('loads only the first showcased thumbnail at once, and leaves the rest to lazy loading', () => {
		render(<ProjectsGrid thumbnailRatios={thumbnailRatios} />);

		const eager = screen
			.getAllByRole('img', { name: /^Thumbnail image for/, hidden: true })
			.filter((thumbnail) => thumbnail.getAttribute('loading') !== 'lazy');

		expect(eager).toEqual([screen.getByRole('img', { name: `Thumbnail image for ${showcaseProject.name}` })]);
	});

	it('styles the link buttons of every project with one shared CSS class', () => {
		render(<ProjectsGrid thumbnailRatios={thumbnailRatios} />);

		const buttons = projects.flatMap(({ name, urls }) =>
			urls.map(({ text }) => screen.getByRole('link', { name: `${text} (${name})`, hidden: true })),
		);

		expect(new Set(buttons.map((button) => button.className)).size).toBe(1);
	});

	it.each(projects)('keeps the $id thumbnail file at most 1280 pixels wide', async ({ id }) => {
		const { width } = await sharp(`public/images/projects/${id}/thumbnail.webp`).metadata();

		expect(width).toBeLessThanOrEqual(1280);
	});

	it('asks for each thumbnail at the width its own shape needs', () => {
		const [square, wide] = projects.filter(({ objectFit }) => objectFit !== 'contain');
		render(<ProjectsGrid thumbnailRatios={{ ...thumbnailRatios, [square.id]: 1, [wide.id]: 2 }} />);
		const sizesOf = ({ name }: typeof wide) =>
			screen.getByRole('img', { name: `Thumbnail image for ${name}`, hidden: true }).getAttribute('sizes');

		expect(sizesOf(square)).toContain('(min-width: 900px) 24vw,');
		expect(sizesOf(wide)).toContain('(min-width: 900px) 36vw,');
	});
});

describe('ProjectsGrid video previews', () => {
	const project = projects.find((candidate) => candidate.youtubeURL && candidate.showcase);

	if (!project?.youtubeURL) {
		throw new Error('ProjectsGrid video preview tests need a showcase project with a YouTube URL.');
	}

	const { name, youtubeURL } = project;

	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.runOnlyPendingTimers();
		jest.useRealTimers();
	});

	/** Hovers the project card long enough for its preview to load. */
	function hoverProject() {
		render(<ProjectsGrid thumbnailRatios={thumbnailRatios} />);
		fireEvent.mouseEnter(screen.getByRole('link', { name: `Project: ${name}` }));
		act(() => {
			jest.advanceTimersByTime(DELAYS.PROJECT_HOVER_VIDEO);
		});
	}

	it('plays the YouTube preview on hover once Embedded videos is allowed', () => {
		saveConsent(ACCEPT_ALL);

		hoverProject();

		expect(screen.getByLabelText(`YouTube video for ${name}`)).toHaveAttribute('src', `${youtubeURL}&autoplay=1`);
	});

	it('keeps the thumbnail on hover while Embedded videos is refused', () => {
		saveConsent(ESSENTIAL_ONLY);

		hoverProject();

		expect(screen.queryByLabelText(`YouTube video for ${name}`)).not.toBeInTheDocument();
		expect(screen.getByRole('img', { name: `Thumbnail image for ${name}` })).toBeInTheDocument();
	});
});

describe('ProjectsGrid responsive columns', () => {
	// MUI's default container width, and the divisor every card size derives from.
	const gridColumns = 12;

	const collectRules = (): string[] => {
		const rules: string[] = [];

		Array.from(document.styleSheets).forEach((sheet) => {
			try {
				Array.from(sheet.cssRules).forEach((rule) => rules.push(rule.cssText));
			} catch {
				// Cross-origin sheets are not readable; none are expected in jsdom.
			}
		});

		return rules;
	};

	// Parses the card's `size` back out of the `width: calc(...)` rule Emotion emits for a breakpoint.
	const sizeAt = (rules: string[], minWidth: string): number[] => {
		const matched = rules
			.filter((rule) => rule.includes(`min-width:${minWidth}`) && rule.includes('width: calc(100% *'))
			.join('\n')
			.match(/calc\(100% \* (\d+)/g);

		return [...new Set(matched ?? [])].map((match) => Number(match.replace('calc(100% * ', '')));
	};

	let rules: string[];

	beforeEach(() => {
		jest.clearAllMocks();

		const { container } = render(
			<ThemeRegistry>
				<ProjectsGrid thumbnailRatios={thumbnailRatios} />
			</ThemeRegistry>,
		);

		// Earlier renders leave their rules in the document, and Emotion's shared cache never reinserts a rule it has
		// inserted, so only rules for a class this render carries are read.
		const classNames = new Set(
			Array.from(container.querySelectorAll('[class]')).flatMap((node) => [...node.classList]),
		);
		rules = collectRules().filter((rule) => [...classNames].some((className) => rule.includes(`.${className}`)));
	});

	it('renders a 12 column grid container', () => {
		expect(rules.some((rule) => rule.includes(`--Grid-parent-columns: ${gridColumns}`))).toBe(true);
	});

	it.each([
		{ breakpoint: 'sm', expectedColumns: 2, minWidth: '600px' },
		{ breakpoint: 'md', expectedColumns: 3, minWidth: '900px' },
		{ breakpoint: 'lg', expectedColumns: 3, minWidth: '1200px' },
		{ breakpoint: 'xl', expectedColumns: 4, minWidth: '1536px' },
		{ breakpoint: 'xxl', expectedColumns: 6, minWidth: '2560px' },
	] as const)('renders $expectedColumns columns from $minWidth ($breakpoint)', ({ expectedColumns, minWidth }) => {
		// A card spans `gridColumns / expectedColumns` slots, so 6 columns is a size of 2 out of 12.
		expect(sizeAt(rules, minWidth)).toEqual([gridColumns / expectedColumns]);
	});

	it('widens both max-width caps on ultra-wide screens', () => {
		const ultraWide = rules.filter((rule) => rule.includes('min-width:2560px'));

		expect(ultraWide.some((rule) => rule.includes('max-width: 2560px'))).toBe(true);
		expect(ultraWide.some((rule) => rule.includes('max-width: 90%'))).toBe(true);
	});
});
