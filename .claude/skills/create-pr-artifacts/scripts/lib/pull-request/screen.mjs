// Decides whether a pull request is shown on a desktop or on a phone, once for every artifact that opens a page.

/** The most characters of a reason. */
const MAX_REASON = 200;

/** The screens, with the name of the size at which a page is opened. */
const SIZES = { desktop: 'desktop', phone: 'mobile' };

/** What to write about the screen. */
export const SCREEN_RULE =
	'`screen` is only for two cases: the user named a screen, or the change is made for phones, as touch or a small layout is. Then write {"show":"phone","reason":""}. A phone that is only mentioned is no reason. Left out, the change is shown on a desktop, and a mobile app on a phone.';

/**
 * The screen that a pull request is shown on.
 *
 * @typedef {object} Screen
 * @property {'desktop' | 'phone'} show Which one.
 * @property {string} reason Why.
 * @property {boolean} isOnly Whether the other one says nothing about the change, as with a mobile app.
 */

/**
 * Checks what the data file says about the screen.
 *
 * @param {import('./forms/checker.mjs').Checker} check Collects the problems.
 * @param {unknown} screen The value, which may be left out.
 * @param {string} path Its path in the data.
 */
export function checkScreen(check, screen, path) {
	if (screen === undefined) {
		return;
	}

	check.keys(screen, path, ['show', 'reason']);
	check.text(screen?.reason, `${path}.reason`, MAX_REASON);

	if (!Object.hasOwn(SIZES, screen?.show ?? '')) {
		check.add(`${path}.show`, `must be one of ${Object.keys(SIZES).join(', ')}`);
	}
}

/**
 * Chooses the screen for a whole pull request.
 *
 * @param {{ screen?: { show: 'desktop' | 'phone', reason: string } }} change The change, as the data file describes it.
 * @param {boolean} isMobileApp Whether the application is one for phones.
 * @returns {Screen} The screen, which is a desktop wherever nothing says otherwise.
 */
export function chooseScreen({ screen }, isMobileApp) {
	if (screen) {
		return { ...screen, isOnly: isMobileApp && screen.show === 'phone' };
	}

	return isMobileApp
		? { show: 'phone', reason: 'the application is a mobile app', isOnly: true }
		: { show: 'desktop', reason: 'nothing says that the change is made for phones', isOnly: false };
}

/** Returns the screen that is not `show`. */
export const otherScreen = (show) => (show === 'phone' ? 'desktop' : 'phone');

/**
 * Returns whether a scene of a demo is on another screen than its pull request.
 *
 * @param {{ kind: string, size?: 'desktop' | 'phone' }} scene The scene.
 * @param {Screen} screen The screen of the pull request.
 */
export const isElsewhere = ({ kind, size }, { show }) => kind === 'ui' && Boolean(size) && size !== show;

/** Returns the name of the size at which a page is opened on a screen. */
export const sizeOf = ({ show }) => SIZES[show];

/** Returns the sizes at which a visual diff compares a page. */
export const sizesOf = (screen) => (screen.isOnly ? [sizeOf(screen)] : Object.values(SIZES));

/**
 * Says which screen was chosen, and how to choose the other one.
 *
 * @param {Screen} screen The screen.
 * @returns {string} One line.
 */
export function describeScreen({ show, reason }) {
	return `Shown on a ${show}: ${reason.replace(/\.$/, '')}. If that is wrong, add "screen":{"show":"${otherScreen(show)}","reason":"..."} to \`change\`.`;
}
