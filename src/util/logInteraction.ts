import { logAnalyticsEvent } from '@configs/firebase';

/**
 * Logs a visitor's click or hover to analytics, repeating the event's name in its parameters.
 * @param name The event name, such as `navbar_home`
 * @param type How the visitor interacted
 */
export function logInteraction(name: string, type: 'click' | 'hover'): void {
	logAnalyticsEvent(name, { name, type });
}
