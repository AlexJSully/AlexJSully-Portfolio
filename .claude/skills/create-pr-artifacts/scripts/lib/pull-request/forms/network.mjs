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
		`Network: the page shows every call that both commits make, by their order: how many, which are open together, what follows a failure, and what is sent. \`cases\` holds up to ${MAX_CASES} situations in which that differs, such as a service that fails twice, or a list of several items. It never shows how long a call took: how fast the project's own server answers belongs in \`performance\`. Where the two would tell a reviewer the same, keep the one that answers their question, and skip the other with that reason.`,
		`\`summary\` says in up to 300 characters what the caller now does and why, without a number. Bring the situation about through \`answers\`: a repair of retries needs an answer that fails, a cache needs the same request twice, and a call for each item needs several items. Never make up how a service behaves to bring a difference about. \`page.loads\` can add ${'\`document\`, \`stylesheet\`, \`script\`, \`image\`, \`font\` and \`media\`'} to the requests for data of a page, for a change in what a page loads.`,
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
