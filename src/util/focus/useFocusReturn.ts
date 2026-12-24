import { focusMainContent } from '@util/focus/focusMainContent';
import { type RefObject, useCallback, useRef } from 'react';

/** What {@link useFocusReturn} gives a region that takes focus while it is open. */
interface FocusReturn {
	/** Remembers an element to return focus to, unless one is already remembered or the element is inside the region. */
	rememberFocus: (_element: EventTarget | null) => void;
	/**
	 * Returns focus to the remembered element, or to the main content when that is unknown, gone, or the page body, which
	 * Safari leaves focused after a click on a link.
	 */
	restoreFocus: () => void;
}

/**
 * Remembers where focus was before it entered a region, and returns it there when the region closes.
 * @param regionRef The region
 */
export function useFocusReturn(regionRef: RefObject<HTMLElement | null>): FocusReturn {
	const originRef = useRef<HTMLElement | null>(null);

	const rememberFocus = useCallback(
		(element: EventTarget | null) => {
			if (originRef.current === null && element instanceof HTMLElement && !regionRef.current?.contains(element)) {
				originRef.current = element;
			}
		},
		[regionRef],
	);

	const restoreFocus = () => {
		const origin = originRef.current;
		originRef.current = null;

		if (origin?.isConnected && origin !== document.body) {
			origin.focus();
		} else {
			focusMainContent();
		}
	};

	return { rememberFocus, restoreFocus };
}
