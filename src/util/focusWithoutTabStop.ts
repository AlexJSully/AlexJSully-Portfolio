/**
 * Moves focus to an element that takes no focus itself, making it focusable only for as long as it holds focus, so the
 * page keeps no permanent `tabindex` that a click could land on.
 */
export function focusWithoutTabStop(element: HTMLElement, options?: FocusOptions): void {
	element.setAttribute('tabindex', '-1');
	element.addEventListener('blur', () => element.removeAttribute('tabindex'), { once: true });
	element.focus(options);
}
