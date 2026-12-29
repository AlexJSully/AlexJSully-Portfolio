// The form of the network calls that a change alters, and its checks.
import {
	BLANK_FILE,
	BLANK_SERVICE,
	MAX_CASES,
	PLAY_RULES,
	SERVICE_RULES,
	checkCases,
	checkFiles,
	checkServices,
	coversOfCases,
} from './situation.mjs';

/** What to fill in, what the form does not show, and how it is checked. */
export const network = {
	form: {
		summary: '',
		files: [BLANK_FILE],
		services: [BLANK_SERVICE],
		cases: [{ covers: [''], title: '', command: '', answers: [] }],
	},
	rules: [
		`Network: \`cases\` holds up to ${MAX_CASES} situations in which the change alters which calls are made, how often, in which order, at the same time or one after another, whether the caller pauses before it tries again, what happens after a failure, or what is sent. \`summary\` says in up to 300 characters what the caller now does and why, without a number. Bring the situation about through \`answers\`: a repair of retries needs an answer that fails, a cache needs the same request twice, and a call for each item needs several items. \`page.loads\` can add ${'`document`, `stylesheet`, `script`, `image`, `font` and `media`'} to the requests for data of a page.`,
		...PLAY_RULES,
		...SERVICE_RULES,
	],
	/** Returns the behaviours it shows. */
	covers: coversOfCases,
	/** Checks the filled-in form. */
	check(check, data, path, context) {
		check.keys(data, path, Object.keys(network.form));
		check.statement(data.summary, `${path}.summary`, 300);
		checkFiles(check, data.files, `${path}.files`);
		checkServices(check, data.services, `${path}.services`);
		checkCases(check, data, path, context);
	},
};
