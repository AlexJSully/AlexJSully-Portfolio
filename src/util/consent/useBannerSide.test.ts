import { act, renderHook, screen } from '@testing-library/react';
import { useBannerSide } from './useBannerSide';

const PAGE_HEIGHT = 3000;
const BANNER_HEIGHT = 200;

/** Gives an element a place in the window, since jsdom lays nothing out. */
function place(element: HTMLElement, { bottom, left }: { bottom: number; left: number }): void {
	const width = 300;
	const height = 40;
	jest.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, bottom - height, width, height));
}

/** Renders the hook for the banner on the page. */
function renderBannerSide(initialProps = { fixed: true }) {
	const bannerRef = { current: screen.getByRole('region', { name: 'Banner' }) };

	return renderHook(({ fixed }) => useBannerSide(bannerRef, fixed), { initialProps });
}

/** Focuses the page's link or button with the given name. */
function focus(name: string): void {
	act(() => screen.getByText(name).focus());
}

describe('useBannerSide', () => {
	const scrollIntoView = jest.fn();
	/** Tells the hook that the banner changed size. */
	let reportResize: () => void;

	beforeEach(() => {
		document.body.innerHTML = `
			<section aria-label='Banner'><button type='button'>Accept all</button></section>
			<a href='#early'>Early link</a>
			<a href='#last'>Last link</a>
			<a href='#aside'>Link beside the banner</a>
			<section tabindex='-1'>Last section</section>`;
		const banner = screen.getByRole('region', { name: 'Banner' });
		jest.spyOn(banner, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 628, 358, BANNER_HEIGHT));
		jest.spyOn(banner, 'offsetHeight', 'get').mockReturnValue(BANNER_HEIGHT);
		jest.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(PAGE_HEIGHT);
		place(screen.getByText('Early link'), { bottom: PAGE_HEIGHT - 1000, left: 40 });
		place(screen.getByText('Last link'), { bottom: PAGE_HEIGHT - 20, left: 40 });
		place(screen.getByText('Link beside the banner'), { bottom: PAGE_HEIGHT - 20, left: 500 });
		place(screen.getByText('Last section'), { bottom: PAGE_HEIGHT - 20, left: 40 });

		// Layout APIs jsdom omits.
		Element.prototype.scrollIntoView = scrollIntoView;
		jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
		window.ResizeObserver = jest.fn((report: ResizeObserverCallback) => {
			const observer: ResizeObserver = { disconnect: () => {}, observe: () => {}, unobserve: () => {} };
			reportResize = () => report([], observer);

			return observer;
		});
	});

	afterEach(() => {
		jest.restoreAllMocks();
		scrollIntoView.mockClear();
		Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
		Reflect.deleteProperty(window, 'ResizeObserver');
		document.body.innerHTML = '';
	});

	it('moves the banner up for a link too near the end of the page, and back down for one that is not', () => {
		const { result } = renderBannerSide();
		expect(result.current).toBe('bottom');

		focus('Last link');
		expect(result.current).toBe('top');

		focus('Early link');
		expect(result.current).toBe('bottom');
	});

	it('leaves the banner at the bottom for a link beside it', () => {
		const { result } = renderBannerSide();

		focus('Link beside the banner');

		expect(result.current).toBe('bottom');
	});

	it('moves the banner up when resizing the window brings it over the focused link', () => {
		const { result } = renderBannerSide();
		focus('Link beside the banner');

		place(screen.getByText('Link beside the banner'), { bottom: PAGE_HEIGHT - 20, left: 40 });
		act(() => window.dispatchEvent(new Event('resize')));

		expect(result.current).toBe('top');
	});

	it('moves the banner up when it becomes fixed over a link that already has focus', () => {
		const { rerender, result } = renderBannerSide({ fixed: false });
		focus('Last link');
		expect(result.current).toBe('bottom');

		rerender({ fixed: true });

		expect(result.current).toBe('top');
	});

	it('leaves the banner and the scroll alone for a page section focused as a scroll target', () => {
		const { result } = renderBannerSide();

		focus('Last section');

		expect(result.current).toBe('bottom');
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it('does not scroll back to a link focused by the mouse when the banner becomes fixed', () => {
		const { rerender } = renderBannerSide({ fixed: false });
		jest.spyOn(screen.getByText('Last link'), 'matches').mockReturnValue(false);
		focus('Last link');

		rerender({ fixed: true });

		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it('leaves the banner where it is for a link focused by the mouse', () => {
		const { result } = renderBannerSide();
		const link = screen.getByText('Last link');
		// jsdom matches :focus-visible on every focused element, however it was focused.
		jest.spyOn(link, 'matches').mockReturnValue(false);

		focus('Last link');

		expect(result.current).toBe('bottom');
	});

	it('holds the banner still while one of its own buttons takes focus, so a mouse press on it still clicks', () => {
		const { result } = renderBannerSide();
		focus('Last link');

		focus('Accept all');

		expect(result.current).toBe('top');
	});

	it('leaves the banner where it is while it is inert', () => {
		const { result } = renderBannerSide();
		screen.getByRole('region', { name: 'Banner' }).setAttribute('inert', '');

		focus('Last link');

		expect(result.current).toBe('bottom');
	});

	it('keeps scrolling clear of the banner on the side it is on, and scrolls to the focused link when it moves', () => {
		const { style } = document.documentElement;
		renderBannerSide();
		expect(style.scrollPaddingBottom).toBe('232px');
		expect(scrollIntoView).not.toHaveBeenCalled();

		focus('Last link');

		expect(style.scrollPaddingBottom).toBe('16px');
		expect(style.scrollPaddingTop).toBe('calc(var(--header-clearance) + 216px)');
		expect(scrollIntoView.mock.contexts).toEqual([screen.getByText('Last link')]);
		expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
	});

	it('updates the scroll padding when the banner changes height', () => {
		renderBannerSide();
		jest.spyOn(screen.getByRole('region', { name: 'Banner' }), 'offsetHeight', 'get').mockReturnValue(300);

		reportResize();

		expect(document.documentElement.style.scrollPaddingBottom).toBe('332px');
	});

	it.each([
		['the banner grows', () => reportResize()],
		['the window is resized', () => window.dispatchEvent(new Event('resize'))],
	])('scrolls a focused link clear when %s over it', (_change, resize) => {
		renderBannerSide();
		focus('Early link');
		place(screen.getByText('Early link'), { bottom: 700, left: 40 });

		act(resize);

		expect(scrollIntoView.mock.contexts).toEqual([screen.getByText('Early link')]);
		expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
	});

	it('moves the banner up when it grows over a link that cannot scroll clear', () => {
		const { result } = renderBannerSide();
		focus('Link beside the banner');
		place(screen.getByText('Link beside the banner'), { bottom: 700, left: 40 });
		jest.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(720);

		act(reportResize);

		expect(result.current).toBe('top');
	});

	it('does not scroll back to a focused link that the banner does not cover', () => {
		renderBannerSide();
		focus('Early link');

		act(reportResize);

		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it('gives the stylesheet the page height while the banner is fixed', () => {
		const { style } = document.documentElement;
		const { rerender } = renderBannerSide();
		expect(style.getPropertyValue('--page-height')).toBe(`${PAGE_HEIGHT}px`);

		rerender({ fixed: false });

		expect(style.getPropertyValue('--page-height')).toBe('');
	});

	it("stops the browser's own scroll, aimed for the banner's other side, before scrolling to the focused link", () => {
		renderBannerSide();

		focus('Last link');

		expect(window.scrollTo).toHaveBeenCalledWith({ behavior: 'instant', top: window.scrollY });
		expect(jest.mocked(window.scrollTo).mock.invocationCallOrder[0]).toBeLessThan(
			scrollIntoView.mock.invocationCallOrder[0],
		);
	});

	it('clears its scroll padding and returns the banner to the bottom once it is no longer fixed', () => {
		const { style } = document.documentElement;
		const { rerender, result } = renderBannerSide();
		focus('Last link');

		rerender({ fixed: false });

		expect(result.current).toBe('bottom');
		expect(style.scrollPaddingTop).toBe('');
		expect(style.scrollPaddingBottom).toBe('');
	});
});
