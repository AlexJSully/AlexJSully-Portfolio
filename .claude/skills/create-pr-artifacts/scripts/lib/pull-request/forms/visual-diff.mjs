// The form of the visual comparison, and its checks.
import { checkCovers } from './change.mjs';
import { STEP_RULES, checkPage } from './checker.mjs';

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
		`Visual diff: every state that looks different after the change and shows something else of a behaviour, however many, all in this one artifact, whose page has a tab for each. A state has up to 90 characters in its title and 400 in its summary. One that cannot be shown is left out, and \`build\` says why.`,
		`\`steps\` lead from a fresh page to the state. Where the page remembers a tutorial, a banner or saved data, begin with a \`store\` step that holds the key and a synthetic value in the form that the code reads, or use \`scene\`.`,
		`Each state is captured on a desktop (1280 by 800) and a phone (390 by 844) with the same steps. Add "on":"mobile" or "on":"desktop" to a step that only one of them needs, such as opening a panel that a phone keeps closed. Put the states that show the most first: where the page would be larger than GitHub takes, it keeps every state, leaves out pictures of the second size from the last state on, and says so there.`,
		...STEP_RULES,
	],
	/** Returns the behaviours it shows. */
	covers: ({ states }) => states.flatMap(({ covers }) => covers),
	/** Checks the filled-in form. */
	check(check, data, path, context) {
		check.keys(data, path, ['states']);
		check.list(data.states, `${path}.states`, 1).forEach((state, index) => {
			const at = `${path}.states[${index}]`;

			check.keys(state, at, ['covers', 'title', 'summary', 'path', 'steps', 'colorScheme']);
			checkCovers(check, state.covers, `${at}.covers`, context);
			check.prose(state.title, `${at}.title`, 90);
			check.statement(state.summary, `${at}.summary`, 400, { about: state.title });
			checkPage(check, state, at, { fields: ['on'], things: context.things });
		});
	},
};
