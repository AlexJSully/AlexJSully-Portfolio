import { type RefObject, useEffect, useState } from 'react';

/** The end of the window the fixed consent banner sits at. */
export type BannerSide = 'bottom' | 'top';

/** Space between the banner and the edge it sits at, and again between the banner and a focused element, in pixels. */
const GAP = 16;

/** Tells whether the banner, at the bottom of the window, covers an element even with the page scrolled to its end. */
function isOutOfReach(element: HTMLElement, banner: HTMLElement): boolean {
	const { bottom, left } = element.getBoundingClientRect();
	const roomBelow = document.documentElement.scrollHeight - window.scrollY - bottom;

	return left < banner.getBoundingClientRect().right && roomBelow < banner.offsetHeight + 2 * GAP;
}

/**
 * Chooses the end of the window for the fixed consent banner, so it never hides the element with keyboard focus: the
 * bottom, or the top while that element is too near the end of the page to scroll above the banner. Also sets the
 * page's scroll padding, so an element focused by keyboard scrolls clear of the banner and the header.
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

		const makeWay = ({ target }: FocusEvent) => {
			const banner = bannerRef.current;
			if (banner === null || banner.hasAttribute('inert') || !(target instanceof HTMLElement)) {
				return;
			}

			// The banner holds still under a mouse press, on itself or on the page, which would otherwise miss its target.
			if (!banner.contains(target) && target.matches(':focus-visible')) {
				setSide(isOutOfReach(target, banner) ? 'top' : 'bottom');
			}
		};
		document.addEventListener('focusin', makeWay);

		return () => {
			document.removeEventListener('focusin', makeWay);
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
			if (side === 'top') {
				style.scrollPaddingTop = `calc(var(--header-clearance) + ${banner.offsetHeight + GAP}px)`;
				style.scrollPaddingBottom = `${GAP}px`;
			} else {
				style.scrollPaddingBottom = `${banner.offsetHeight + 2 * GAP}px`;
			}
		};
		keepClear();
		const observer = new ResizeObserver(keepClear);
		observer.observe(banner);

		// The browser's own scroll to the focused element allows for the banner's other side, so it is stopped first: a
		// smooth one would otherwise run on whenever the element is already clear.
		const focused = document.activeElement;
		if (focused !== document.body && !banner.contains(focused)) {
			window.scrollTo({ behavior: 'instant', top: window.scrollY });
			focused?.scrollIntoView({ block: 'nearest' });
		}

		return () => {
			observer.disconnect();
			style.scrollPaddingTop = '';
			style.scrollPaddingBottom = '';
		};
	}, [bannerRef, fixed, side]);

	return side;
}
