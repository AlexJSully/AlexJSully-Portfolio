import { MAIN_CONTENT_ID } from '@constants/routes';
import { focusWithoutTabStop } from '@util/focus/focusWithoutTabStop';

/** Moves focus to the main content without scrolling the page, leaving no permanent tab stop on it. */
export function focusMainContent(): void {
	const main = document.getElementById(MAIN_CONTENT_ID);
	if (main !== null) {
		focusWithoutTabStop(main, { preventScroll: true });
	}
}
