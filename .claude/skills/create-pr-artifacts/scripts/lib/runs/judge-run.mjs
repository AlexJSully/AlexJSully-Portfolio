// Holds what came out of a run to what is right.

/** Returns a text with every run of space as one, so that a line break decides nothing. */
const flat = (text) => text.replace(/\s+/g, ' ');

/** How each expectation is checked, and what a reader sees of it. */
const CHECKS = {
	has: { say: (text) => `Shows \`${text}\``, isMet: ({ text }, wanted) => flat(text).includes(flat(wanted)) },
	lacks: {
		say: (text) => `Does not show \`${text}\``,
		isMet: ({ text }, wanted) => !flat(text).includes(flat(wanted)),
	},
	exit: { say: (code) => `Ends with exit code \`${code}\``, isMet: ({ exit }, wanted) => exit === wanted },
	status: {
		say: (code) => `Answers with status \`${code}\``,
		isMet: ({ statuses }, wanted) => statuses.at(-1) === wanted,
	},
	shows: { say: (selector) => `Has \`${selector}\` in view`, isMet: ({ visible }, wanted) => visible[wanted] },
	hides: {
		say: (selector) => `Does not have \`${selector}\` in view`,
		isMet: ({ visible }, wanted) => !visible[wanted],
	},
};

/** What every run on a page has to meet beside its expectations. */
const STEPS = 'Every step can be done';

/** How an expectation starts, with how the opposite of it does. */
const OPPOSITES = {
	'Does not show': 'Shows',
	'Does not have': 'Has',
	Shows: 'Does not show',
	Has: 'Does not have',
	'Ends with': 'Does not end with',
	'Answers with': 'Does not answer with',
	'Every step': 'Not every step',
};

/**
 * Says what a run does that does not meet an expectation.
 *
 * @param {string} say The expectation, as `judgeRun` says it.
 * @returns {string} The opposite, such as `Does not show` for `Shows`.
 */
export function sayOpposite(say) {
	const start = Object.keys(OPPOSITES).find((words) => say.startsWith(`${words} `));

	return `${OPPOSITES[start]}${say.slice(start.length)}`;
}

/**
 * What is right in a situation.
 *
 * @typedef {{ has?: string, lacks?: string, exit?: number, status?: number, shows?: string, hides?: string, why?: string }} Expected
 */

/** Returns the selectors that have to be looked for on the page. */
export const selectorsOf = ({ shows, hides }) => [shows, hides].filter(Boolean);

/**
 * Checks one run.
 *
 * @param {import('./run-case.mjs').Outcome} outcome What came out.
 * @param {Expected} expect What is right.
 * @returns {{ say: string, isMet: boolean }[]} Each expectation, and whether the run meets it.
 */
export function judgeRun(outcome, expect) {
	const checks = Object.entries(CHECKS)
		.filter(([name]) => expect[name] !== undefined)
		.map(([name, { say, isMet }]) => ({ say: say(expect[name]), isMet: Boolean(isMet(outcome, expect[name])) }));

	return outcome.png ? [{ say: STEPS, isMet: !outcome.failed }, ...checks] : checks;
}

/**
 * Checks every run of one commit.
 *
 * @param {import('./run-case.mjs').Outcome[]} outcomes What came out of each.
 * @param {Expected} expect What is right.
 * @returns {{ outcome: import('./run-case.mjs').Outcome, checks: { say: string, isMet: boolean }[], wrong: number, runs: number }}
 *     A run that is wrong when there is one, or else the first, with its checks, and how many runs were wrong.
 */
export function judgeRuns(outcomes, expect) {
	const judged = outcomes.map((outcome) => {
		const checks = judgeRun(outcome, expect);

		return { outcome, checks, isRight: checks.every(({ isMet }) => isMet) };
	});
	const { outcome, checks } = judged.find(({ isRight }) => !isRight) ?? judged[0];

	return { outcome, checks, wrong: judged.filter(({ isRight }) => !isRight).length, runs: outcomes.length };
}
