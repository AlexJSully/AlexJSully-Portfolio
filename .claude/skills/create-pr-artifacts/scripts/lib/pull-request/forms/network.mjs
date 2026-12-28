// The form of the network calls that a change alters, and its checks.
import {
	BLANK_FILE,
	BLANK_SERVICE,
	PLAY_RULES,
	SERVICE_RULES,
	checkFiles,
	checkServices,
	checkSituation,
} from './situation.mjs';

/** The most situations. */
const MAX_CASES = 3;

/** What to fill in, what the form does not show, and how it is checked. */
export const network = {
	form: {
		summary: '',
		files: [BLANK_FILE],
		services: [BLANK_SERVICE],
		cases: [{ covers: [''], title: '', command: '', answers: [] }],
	},
	rules: [
		`Network: \`cases\` holds up to ${MAX_CASES} situations in which the change alters which calls are made, how often, in which order, at the same time or one after another, how long the caller waits, what happens after a failure, or what is sent. \`summary\` says in up to 300 characters what the caller now does and why, without a number. Bring the situation about through \`answers\`: a repair of retries needs an answer that fails, a cache needs the same request twice, and a call for each item needs several items. \`page.loads\` can add ${'`document`, `stylesheet`, `script`, `image`, `font` and `media`'} to the requests for data of a page.`,
		...PLAY_RULES,
		...SERVICE_RULES,
	],
	/** Returns the behaviours it shows. */
	covers: ({ cases }) => cases.flatMap(({ covers }) => covers ?? []),
	/** Checks the filled-in form. */
	check(check, data, path, context) {
		check.keys(data, path, Object.keys(network.form));
		check.text(data.summary, `${path}.summary`, 300);
		checkFiles(check, data.files, `${path}.files`);
		checkServices(check, data.services, `${path}.services`);

		const cases = check.list(data.cases, `${path}.cases`, 1, MAX_CASES);

		cases.forEach((item, index) =>
			checkSituation(check, item, `${path}.cases[${index}]`, context, { services: data.services }),
		);

		if (cases.length > 0 && cases.every(({ covers }) => covers === undefined)) {
			check.add(`${path}.cases`, 'show no behaviour of `change`; one of them needs `covers`');
		}
	},
};
