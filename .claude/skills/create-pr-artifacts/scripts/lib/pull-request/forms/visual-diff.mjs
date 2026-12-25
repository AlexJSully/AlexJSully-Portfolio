// The form of the visual comparison, and its checks.
import { STEP_RULES, checkPage } from './checker.mjs';

/** The most states compared on the page. */
const MAX_STATES = 3;

/** What to fill in, what the form does not show, and how it is checked. */
export const visualDiff = {
	form: {
		states: [
			{ title: '', summary: '', path: '/', steps: [{ action: 'click', selector: 'role=button[name="Menu"]' }] },
		],
	},
	rules: [
		...STEP_RULES,
		`Visual diff: up to ${MAX_STATES} states, with 90 characters in a title and 400 in a summary. Each is captured on a desktop (1280 by 800) and a phone (390 by 844) with the same steps. Add "on":"mobile" or "on":"desktop" to a step that only one of them needs, such as opening a panel that a phone keeps closed.`,
	],
	/** Checks the filled-in form. */
	check(check, data, path) {
		check.keys(data, path, ['states']);
		check.list(data.states, `${path}.states`, 1, MAX_STATES).forEach((state, index) => {
			const at = `${path}.states[${index}]`;

			check.keys(state, at, ['title', 'summary', 'path', 'steps', 'colorScheme']);
			check.text(state.title, `${at}.title`, 90);
			check.text(state.summary, `${at}.summary`, 400);
			checkPage(check, state, at, ['on']);
		});
	},
};
