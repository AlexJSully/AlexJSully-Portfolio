// The form of the visual comparison, and its checks.
import { checkCovers } from './change.mjs';
import { STEP_RULES, checkPage } from './checker.mjs';

/** The most states compared on the page. */
const MAX_STATES = 3;

/** What to fill in, what the form does not show, and how it is checked. */
export const visualDiff = {
	form: {
		states: [
			{
				covers: [''],
				title: '',
				summary: '',
				path: '/',
				steps: [{ action: 'click', selector: 'role=button[name="Menu"]' }],
			},
		],
	},
	rules: [
		...STEP_RULES,
		`Visual diff: up to ${MAX_STATES} states in which a behaviour that they cover can be seen, with 90 characters in a title and 400 in a summary. Each is captured on a desktop (1280 by 800) and a phone (390 by 844) with the same steps. Add "on":"mobile" or "on":"desktop" to a step that only one of them needs, such as opening a panel that a phone keeps closed.`,
	],
	/** Returns the behaviours it shows. */
	covers: ({ states }) => states.flatMap(({ covers }) => covers),
	/** Checks the filled-in form. */
	check(check, data, path, context) {
		check.keys(data, path, ['states']);
		check.list(data.states, `${path}.states`, 1, MAX_STATES).forEach((state, index) => {
			const at = `${path}.states[${index}]`;

			check.keys(state, at, ['covers', 'title', 'summary', 'path', 'steps', 'colorScheme']);
			checkCovers(check, state.covers, `${at}.covers`, context);
			check.prose(state.title, `${at}.title`, 90);
			check.statement(state.summary, `${at}.summary`, 400, { about: state.title });
			checkPage(check, state, at, { fields: ['on'], things: context.things });
		});
	},
};
