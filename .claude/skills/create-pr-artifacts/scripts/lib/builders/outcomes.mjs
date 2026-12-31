// Runs the code of a caller on both commits, unchanged and after its edit, and refuses what does not prove the entry of the
// contract that it is for.
import { CliError } from '../core/cli-error.mjs';
import { endsInError, playsOf } from '../runs/caller-runs.mjs';
import { runCase } from '../runs/run-case.mjs';
import { requireTaken } from '../runs/stand-in.mjs';
import { findTypedResult } from '../runs/typed-results.mjs';

/** The most characters of what came out that a refusal quotes. */
const MOST_QUOTED = 600;

/** The notices of which the unchanged code ends with an error on the head commit. */
const FAILING = ['run', 'build'];

/**
 * What came out for one entry.
 *
 * @typedef {{ before: Given, after: Given, edited: Given | null, runs: number }} Outcome
 * @typedef {import('../runs/caller-runs.mjs').Given} Given
 */

/** Leaves out what no page shows. */
const shorten = ({ text, exit, statuses }) => ({
	text,
	...(exit === undefined ? { statuses } : { exit }),
});

/** Returns what every counted run came to, and refuses one that differs from run to run. */
function steadyOf(outcomes, name) {
	const given = outcomes.map(shorten);
	const other = given.find((item) => JSON.stringify(item) !== JSON.stringify(given[0]));

	if (other) {
		throw new CliError(
			`${name} gives something else in every run, such as a time or a random name. Leave that out, or fix its value. It came to:\n${given[0].text.slice(0, MOST_QUOTED)}\nand to:\n${other.text.slice(0, MOST_QUOTED)}`,
		);
	}

	return given[0];
}

/** Refuses an outcome that does not bear out what the entry says of it. */
function requireProof({ notice }, { before, after, edited }) {
	const quote = ({ text }) => `It came to:\n${text.slice(0, MOST_QUOTED)}`;
	const isFailing = FAILING.includes(notice);

	if (before.text === after.text && endsInError(before) === endsInError(after)) {
		throw new CliError(
			`the unchanged code gives the same on both commits, so it does not show what differs. Read when the change applies, and give it synthetic data that it applies to. ${quote(after)}`,
		);
	}

	if (notice !== 'result' && endsInError(before)) {
		throw new CliError(
			`the unchanged code ends with an error on the base commit, so no caller has it today. ${quote(before)}`,
		);
	}

	if (isFailing !== endsInError(after)) {
		throw new CliError(
			`\`notice\` is \`${notice}\`, and the unchanged code ends ${isFailing ? 'without' : 'with'} an error on the head commit. Correct \`notice\`${isFailing ? ', or let the program end with the error that a caller gets' : ''}. ${quote(after)}`,
		);
	}

	if (edited && endsInError(edited)) {
		throw new CliError(`the edited code ends with an error on the head commit. Correct the edit. ${quote(edited)}`);
	}
}

/** Refuses a result that only the program of the form holds. What the other commit gives as well decides nothing. */
function requireUntyped({ calls, outcome }, { before, after }, files) {
	const commands = playsOf(outcome).map(({ command = '' }) => command);
	const [programs, given] = [true, false].map((isProgram) =>
		files
			.filter(({ path }) => commands.some((command) => command.includes(path)) === isProgram)
			.map(({ text }) => text),
	);
	const known = [calls.before, ...given];
	const stageOf = ({ text }) => [{ output: { records: new Map([['it', { value: text }]]), refused: {} } }];
	const typed =
		findTypedResult(programs, [...known, after.text], stageOf(before)) ??
		findTypedResult(programs, [...known, before.text], stageOf(after));

	if (typed) {
		throw new CliError(
			`"${typed.value}" is written in the program that calls the project. Print only what the project's code returns, or throws`,
		);
	}
}

/**
 * Runs what each entry of a contract says how to run.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ entries: Record<string, any>[], services?: import('../runs/stand-in.mjs').Service[], files?: { path: string, text: string }[] }} form
 *     The filled-in form.
 * @returns {Promise<(Outcome | null)[]>} What came out for each entry, or `null` for one that runs nothing.
 * @throws {CliError} When something cannot be run, or does not prove its entry.
 */
export async function recordOutcomes(live, { entries, services = [], files = [] }) {
	const taken = new Set();
	const recorded = [];
	// What comes out is the same in every run, so more runs than the fewest say nothing more.
	const brief = { ...live, mayContinue: () => false };

	for (const [index, entry] of entries.entries()) {
		const { unchanged, edited } = entry.outcome ?? {};
		const play = (item, sides) =>
			runCase(brief, { title: `entries[${index}]`, ...item }, services, [], taken, sides);

		if (!unchanged) {
			recorded.push(null);
			continue;
		}

		try {
			const { base, head } = await play(unchanged);
			const outcome = {
				before: steadyOf(base, 'the unchanged code, on the base commit,'),
				after: steadyOf(head, 'the unchanged code, on the head commit,'),
				edited: edited ? steadyOf((await play(edited, ['head'])).head, 'the edited code') : null,
				runs: base.length,
			};

			requireProof(entry, outcome);
			requireUntyped(entry, outcome, files);
			recorded.push(outcome);
		} catch (error) {
			if (!(error instanceof CliError)) {
				throw error;
			}

			throw new CliError(`entries[${index}].outcome: ${error.message}`, error.exitCode);
		}
	}

	requireTaken([...services, ...entries.flatMap(({ outcome }) => playsOf(outcome))], taken);

	return recorded;
}
