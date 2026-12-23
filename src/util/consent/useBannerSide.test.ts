import { act, renderHook, screen } from '@testing-library/react';
import { useBannerSide } from './useBannerSide';

/** Height of the page, in a window 844px tall. */
const PAGE_HEIGHT = 3000;
const BANNER_HEIGHT = 200;

/** Gives an element a place in the window, since jsdom lays nothing out. */
function place(element: HTMLElement, { bottom, left }: { bottom: number; left: number }): void {
	const width = 300;
	const height = 40;
	jest.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, bottom - height, width, height));
}

/** Renders the hook for the banner on the page. */
function renderBannerSide() {
	const bannerRef = { current: screen.getByRole('region', { name: 'Banner' }) };

	return renderHook(({ fixed }) => useBannerSide(bannerRef, fixed), { initialProps: { fixed: true } });
}

/** Focuses the page's link or button with the given name. */
function focus(name: string): void {
	act(() => screen.getByText(name).focus());
}

describe('useBannerSide', () => {
	const scrollIntoView = jest.fn();
	const scrollTo = jest.fn();

	beforeEach(() => {
		document.body.innerHTML = `
			<section aria-label='Banner'><button type='button'>Accept all</button></section>
			<a href='#early'>Early link</a>
			<a href='#last'>Last link</a>
			<a href='#aside'>Link beside the banner</a>`;
		const banner = screen.getByRole('region', { name: 'Banner' });
		jest.spyOn(banner, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 628, 358, BANNER_HEIGHT));
		jest.spyOn(banner, 'offsetHeight', 'get').mockReturnValue(BANNER_HEIGHT);
		jest.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(PAGE_HEIGHT);
		place(screen.getByText('Early link'), { bottom: PAGE_HEIGHT - 1000, left: 40 });
		place(screen.getByText('Last link'), { bottom: PAGE_HEIGHT - 20, left: 40 });
		place(screen.getByText('Link beside the banner'), { bottom: PAGE_HEIGHT - 20, left: 500 });

		// Layout APIs jsdom omits; the observer reports each element once, as a browser does when observing starts.
		Element.prototype.scrollIntoView = scrollIntoView;
		jest.spyOn(window, 'scrollTo').mockImplementation(scrollTo);
		window.ResizeObserver = jest.fn((report: ResizeObserverCallback) => {
			const observer: ResizeObserver = {
				disconnect: () => {},
				observe: () => report([], observer),
				unobserve: () => {},
			};

			return observer;
		});
	});

	afterEach(() => {
		jest.restoreAllMocks();
		scrollIntoView.mockClear();
		scrollTo.mockClear();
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

	it("stops the browser's own scroll, aimed for the banner's other side, before scrolling to the focused link", () => {
		renderBannerSide();

		focus('Last link');

		expect(scrollTo).toHaveBeenCalledWith({ behavior: 'instant', top: window.scrollY });
		expect(scrollTo.mock.invocationCallOrder[0]).toBeLessThan(scrollIntoView.mock.invocationCallOrder[0]);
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
