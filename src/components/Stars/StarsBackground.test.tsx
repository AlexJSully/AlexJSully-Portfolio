import { DELAYS, MAX_STARS } from '@constants/index';
import { imageAAAAHHHH } from '@helpers/aaaahhhh';
import { act, fireEvent, render, screen } from '@testing-library/react';
import StarsBackground from './StarsBackground';

// Mock Firebase analytics so log calls can be asserted.
jest.mock('@configs/firebase', () => ({
	logAnalyticsEvent: jest.fn(),
}));

describe('StarsBackground', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.useFakeTimers();
		// Math.random is the non-deterministic input behind every star's count, size, and placement.
		jest.spyOn(Math, 'random').mockReturnValue(0.5);
	});

	afterEach(() => {
		act(() => {
			jest.runOnlyPendingTimers();
		});
		jest.useRealTimers();
		jest.restoreAllMocks();
		Reflect.deleteProperty(window, 'matchMedia');
	});

	it('logs analytics once on the first star hover, however many stars are hovered', () => {
		const mockLogAnalyticsEvent = jest.requireMock('@configs/firebase').logAnalyticsEvent;
		render(<StarsBackground />);
		const stars = screen.getAllByTestId('star');

		fireEvent.mouseEnter(stars[0]);
		fireEvent.mouseEnter(stars[1]);

		expect(mockLogAnalyticsEvent).toHaveBeenCalledTimes(1);
		expect(mockLogAnalyticsEvent).toHaveBeenCalledWith('stars-triggered', {
			name: 'stars-triggered',
			type: 'hover',
		});
	});

	it.each([
		{ width: 100, expectedStars: 35 },
		{ width: MAX_STARS + 400, expectedStars: 160 },
	])('renders $expectedStars stars at a window width of $width', ({ width, expectedStars }) => {
		jest.replaceProperty(window, 'innerWidth', width);

		render(<StarsBackground />);

		expect(screen.getAllByTestId('star')).toHaveLength(expectedStars);
	});

	it('renders its stars inside an image named as the starry background', () => {
		render(<StarsBackground />);

		const background = screen.getByRole('img', { name: /starry background/i });

		expect(background).toContainElement(screen.getAllByTestId('star')[0]);
		// imageAAAAHHHH in @helpers/aaaahhhh finds the background by this id.
		expect(background).toHaveAttribute('id', 'sky');
	});

	it('regenerates a fresh field and resumes shooting once every star is spent', () => {
		jest.replaceProperty(window, 'innerWidth', 100);
		render(<StarsBackground />);
		const shooting = (): HTMLElement[] =>
			screen.getAllByTestId('star').filter((star) => star.style.animation.startsWith('shootAway'));

		screen.getAllByTestId('star').forEach((star) => fireEvent.mouseEnter(star));
		// With Math.random at 0.5, each shot lasts 3 s before marking its star spent, and the forced shot first scheduled
		// at 1 s next runs at 5 s, finding every star spent.
		act(() => {
			jest.advanceTimersByTime(5000);
		});

		expect(shooting()).toHaveLength(0);

		act(() => {
			jest.advanceTimersByTime(DELAYS.STAR_ANIMATION_INITIAL);
		});

		expect(shooting()).toHaveLength(1);
	});

	it('adds no CSS rules when it regenerates the field', () => {
		// Steps through different values, so that no two stars share a size, place, or speed.
		let step = 0;
		jest.spyOn(Math, 'random').mockImplementation(() => {
			step = (step + 0.37) % 1;

			return step;
		});
		const countRules = (): number =>
			Array.from(document.styleSheets).reduce((total, sheet) => total + sheet.cssRules.length, 0);
		render(<StarsBackground />);
		const firstStar = screen.getAllByTestId('star')[0];
		const rulesBefore = countRules();

		screen.getAllByTestId('star').forEach((star) => fireEvent.mouseEnter(star));
		// Longer than the slowest shot, at 5 s, plus the longest wait for the next forced one, at 6.5 s.
		act(() => {
			jest.advanceTimersByTime(12000);
		});

		expect(firstStar).not.toBeInTheDocument();
		expect(countRules()).toBe(rulesBefore);
	});

	it('leaves the stars alone when the aaaahhhh easter egg swaps background images', () => {
		render(<StarsBackground />);

		imageAAAAHHHH();

		expect(screen.getAllByTestId('star')[0].style.backgroundImage).toBe('');
	});

	it('leaves no pending timers when unmounted while a star is shooting', () => {
		const { unmount } = render(<StarsBackground />);
		fireEvent.mouseEnter(screen.getAllByTestId('star')[0]);

		unmount();

		expect(jest.getTimerCount()).toBe(0);
	});

	it('leaves no pending timers when unmounted before the initial star animation', () => {
		const { unmount } = render(<StarsBackground />);

		unmount();

		expect(jest.getTimerCount()).toBe(0);
	});

	describe('twinkle', () => {
		let animate: jest.SpyInstance;

		/** The twinkle started on a star. */
		const twinkleOf = (star: HTMLElement): { cancel: jest.Mock } =>
			animate.mock.results[animate.mock.contexts.indexOf(star)].value;

		beforeEach(() => {
			animate = jest
				.spyOn(Element.prototype, 'animate')
				.mockImplementation(() => ({ cancel: jest.fn() }) as unknown as Animation);
		});

		it('loops one Web Animation per star, rather than a CSS animation', () => {
			render(<StarsBackground />);
			const stars = screen.getAllByTestId('star');

			expect(animate.mock.contexts).toEqual(stars);
			expect(animate).toHaveBeenLastCalledWith(expect.objectContaining({ opacity: expect.any(Array) }), {
				duration: 2500,
				iterations: Infinity,
			});
			expect(getComputedStyle(stars[0]).animation).toBe('');
		});

		it('stops the twinkle of a shot star only', () => {
			render(<StarsBackground />);
			const [shot, untouched] = screen.getAllByTestId('star');

			fireEvent.mouseEnter(shot);

			expect(shot.style.animation).toContain('shootAway');
			expect(twinkleOf(shot).cancel).toHaveBeenCalledTimes(1);
			expect(twinkleOf(untouched).cancel).not.toHaveBeenCalled();
		});

		it('holds every star still for a visitor who prefers reduced motion', () => {
			// matchMedia is a browser API jsdom omits.
			window.matchMedia = jest.fn((query: string) => ({
				addEventListener: jest.fn(),
				matches: query === '(prefers-reduced-motion: reduce)',
				removeEventListener: jest.fn(),
			})) as unknown as typeof window.matchMedia;

			render(<StarsBackground />);
			const stars = screen.getAllByTestId('star');
			fireEvent.mouseEnter(stars[0]);
			act(() => {
				jest.advanceTimersByTime(DELAYS.STAR_ANIMATION_INITIAL);
			});

			expect(animate).not.toHaveBeenCalled();
			expect(stars.filter((star) => star.style.animation !== '')).toHaveLength(0);
		});

		it('stops every twinkle on unmount', () => {
			const { unmount } = render(<StarsBackground />);
			const stars = screen.getAllByTestId('star');

			unmount();

			stars.forEach((star) => expect(twinkleOf(star).cancel).toHaveBeenCalledTimes(1));
		});
	});
});
