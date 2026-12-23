import { type RefObject, useEffect, useState } from 'react';

/** The end of the window the fixed consent banner sits at. */
export type BannerSide = 'bottom' | 'top';

/** Space between the banner and the edge it sits at, and again between the banner and a focused element, in pixels. */
export const BANNER_GAP = 16;

/**
 * Returns the control outside the banner that has keyboard focus, or `null`. A page section focused only as a scroll
 * target is not a control.
 */
function focusedControl(banner: HTMLElement): HTMLElement | null {
	const focused = document.activeElement;
	if (!(focused instanceof HTMLElement) || focused.tabIndex < 0 || banner.contains(focused)) {
		return null;
	}

	return focused.matches(':focus-visible') ? focused : null;
}

/** Tells whether the banner, at the bottom of the window, covers an element even with the page scrolled to its end. */
function isOutOfReach(element: HTMLElement, banner: HTMLElement): boolean {
	const { bottom, left } = element.getBoundingClientRect();
	const roomBelow = document.documentElement.scrollHeight - window.scrollY - bottom;

	return left < banner.getBoundingClientRect().right && roomBelow < banner.offsetHeight + 2 * BANNER_GAP;
}

/**
 * Chooses the end of the window for the fixed consent banner, so it never entirely hides the element with keyboard
 * focus: the bottom, or the top while that element is too near the end of the page to scroll above the banner. Also
 * sets the page's scroll padding, so an element focused by keyboard scrolls clear of the banner and the header, and
 * `--page-height`, which the banner's height limit reads.
 * @param bannerRef - The banner's element
 * @param fixed - Whether the banner is showing and fixed to the window
 * @returns The end to place the banner at
 */
export function useBannerSide(bannerRef: RefObject<HTMLElement | null>, fixed: boolean): BannerSide {
	const [side, setSide] = useState<BannerSide>('bottom');

	useEffect(() => {
		if (!fixed) {
			return undefined;
		}

		const makeWay = () => {
			const banner = bannerRef.current;
			if (banner === null || banner.hasAttribute('inert')) {
				return;
			}

			// The banner holds still under a mouse press, on itself or on the page, which would otherwise miss its target.
			const control = focusedControl(banner);
			if (control !== null) {
				setSide(isOutOfReach(control, banner) ? 'top' : 'bottom');
			}
		};
		makeWay();
		document.addEventListener('focusin', makeWay);
		window.addEventListener('resize', makeWay);

		return () => {
			document.removeEventListener('focusin', makeWay);
			window.removeEventListener('resize', makeWay);
			setSide('bottom');
		};
	}, [bannerRef, fixed]);

	useEffect(() => {
		const banner = bannerRef.current;
		if (!fixed || banner === null || typeof ResizeObserver === 'undefined') {
			return undefined;
		}

		const { style } = document.documentElement;
		const keepClear = () => {
			style.setProperty('--page-height', `${document.documentElement.scrollHeight}px`);
			if (side === 'top') {
				style.scrollPaddingTop = `calc(var(--header-clearance) + ${banner.offsetHeight + BANNER_GAP}px)`;
				style.scrollPaddingBottom = `${BANNER_GAP}px`;
			} else {
				style.scrollPaddingBottom = `${banner.offsetHeight + 2 * BANNER_GAP}px`;
			}
		};
		keepClear();
		const observer = new ResizeObserver(keepClear);
		observer.observe(banner);
		observer.observe(document.body);

		// The browser's own scroll to the focused element allows for the banner's other side, so it is stopped first: a
		// smooth one would otherwise run on whenever the element is already clear.
		const control = focusedControl(banner);
		if (control !== null) {
			window.scrollTo({ behavior: 'instant', top: window.scrollY });
			control.scrollIntoView({ block: 'nearest' });
		}

		return () => {
			observer.disconnect();
			style.removeProperty('--page-height');
			style.scrollPaddingTop = '';
			style.scrollPaddingBottom = '';
		};
	}, [bannerRef, fixed, side]);

	return side;
}
