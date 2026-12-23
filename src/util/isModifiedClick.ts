/** The modifier keys a mouse event reports, on a DOM event and a React one alike. */
type ModifierKeys = Pick<MouseEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>;

/** Returns whether a modifier key was held during a click, which asks the browser for a new tab, a window, or a download. */
export function isModifiedClick({ altKey, ctrlKey, metaKey, shiftKey }: ModifierKeys): boolean {
	return altKey || ctrlKey || metaKey || shiftKey;
}
