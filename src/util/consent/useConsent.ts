import { type ConsentChoices, readConsent, subscribeConsent } from '@util/consent/consentStore';
import { useSyncExternalStore } from 'react';

/**
 * Snapshot used while rendering on the server and hydrating, where no cookie can be read.
 * @returns Always `undefined`, so nothing consent-dependent is rendered into the HTML
 */
function getServerSnapshot(): undefined {
	return undefined;
}

/**
 * Reads the visitor's consent choices and re-renders when they change.
 * @returns The choices; `null` while the visitor has not decided; `undefined` until the cookie can be read, during
 * server rendering and hydration
 */
export function useConsent(): Readonly<ConsentChoices> | null | undefined {
	return useSyncExternalStore<Readonly<ConsentChoices> | null | undefined>(
		subscribeConsent,
		readConsent,
		getServerSnapshot,
	);
}

/**
 * Tells whether the visitor allows one purpose, re-rendering only when that answer changes and not on other consent
 * changes.
 * @param purpose The purpose to check
 * @returns `true` once the visitor allows the purpose; `false` while undecided and during server rendering
 */
export function useConsentTo(purpose: keyof ConsentChoices): boolean {
	return useSyncExternalStore(
		subscribeConsent,
		() => readConsent()?.[purpose] === true,
		() => false,
	);
}
