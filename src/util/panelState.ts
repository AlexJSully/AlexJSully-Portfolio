import type { PanelId } from '@constants/routes';
import { clearLocationHash, useLocationHash } from '@util/url/locationHash';
import { useSyncExternalStore } from 'react';

/** IDs of the panels opened by a link click rather than by a URL fragment. */
const requested = new Set<PanelId>();

/** Listeners notified when a panel is opened or closed. */
const listeners = new Set<() => void>();

/**
 * Subscribes to panels opening and closing.
 * @param listener Called after each change
 * @returns A function that removes the subscription
 */
function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * Opens a panel without changing the URL.
 * @param id The panel
 */
export function openPanel(id: PanelId): void {
	requested.add(id);
	listeners.forEach((listener) => listener());
}

/**
 * Closes a panel, removing its URL fragment if a redirect or a shared link opened it that way.
 * @param id The panel
 */
export function closePanel(id: PanelId): void {
	requested.delete(id);
	listeners.forEach((listener) => listener());
	if (window.location.hash === `#${id}`) {
		clearLocationHash();
	}
}

/**
 * Reports whether a panel is open: requested by {@link openPanel}, or named by the URL fragment, which is how a redirect
 * such as `/privacy` opens it.
 * @param id The panel
 * @returns `true` while the panel is open
 */
export function usePanelOpen(id: PanelId): boolean {
	const hash = useLocationHash();
	const isRequested = useSyncExternalStore(
		subscribe,
		() => requested.has(id),
		() => false,
	);

	return isRequested || hash === `#${id}`;
}
