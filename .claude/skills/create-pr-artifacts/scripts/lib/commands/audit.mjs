// Checks the answers to an audit, and finishes the pages of which every statement was approved.
import { askAgain, describeWaiting, finishPages, questionsOf } from '../audit/audit.mjs';
import { readAnswers } from '../audit/questions.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { openCommits } from '../project/commits.mjs';
import { describeResults } from './describe-results.mjs';

/** Refuses all answers when one of them approves a decoy, and asks again with others. */
async function requireReading(run, questions, answers, commits) {
	const missed = questions.flatMap(({ isDecoy }, index) => (isDecoy && answers[index].isYes ? [index + 1] : []));

	if (missed.length === 0) {
		return;
	}

	run.audits = { ...run.audits, redone: (run.audits?.redone ?? 0) + 1 };
	await askAgain(run, commits);

	throw new CliError(
		`Nothing was approved. The evidence beside ${missed.join(', ')} is about something else, and the answer was yes. Read the evidence of every statement, and do all of the audit again: the questions have changed.\n\n${describeWaiting(run).join('\n')}`,
		EXIT.needsAudit,
	);
}

/** Lists the statements that the audit found wrong, each with its place in the data. */
function describeWrong(wrong, dir) {
	return [
		`Found wrong (${wrong.length}):`,
		...wrong.map(({ statement, reason }) => `- ${statement.path}: "${statement.text}"\n  ${reason}`),
		`Correct or remove each in the data file, or name a better source for it, then run: build --run "${dir}". Never answer yes only to get on.`,
	];
}

/**
 * Checks the answers to the audit of a run.
 *
 * @param {Record<string, any>} run The run, updated in place.
 * @param {object} [services] Replacements for what asks GitHub.
 * @returns {Promise<{ text: string, isDone: boolean }>} What to print, and whether no page waits any more.
 * @throws {CliError} When there is nothing to audit, the answers are incomplete, or they approve a decoy.
 */
export async function audit(run, services = {}) {
	const isWaiting = Object.values(run.results ?? {}).some(({ status }) => status === 'draft');

	if (!isWaiting) {
		throw new CliError('No page waits for an audit. Run build first.', EXIT.usage);
	}

	const commits = openCommits(run, services);
	const questions = await questionsOf(run, commits);
	const { by, isFresh, answers } = readAnswers(run, questions);

	await requireReading(run, questions, answers, commits);

	const real = questions
		.map(({ statement, isDecoy }, index) => ({ statement, isDecoy, ...answers[index] }))
		.filter(({ isDecoy }) => !isDecoy);
	const right = real.filter(({ isYes }) => isYes);
	const wrong = real.filter(({ isYes }) => !isYes);
	const decoys = questions.length - real.length;

	run.approved = {
		...run.approved,
		...Object.fromEntries(right.map(({ statement }) => [statement.id, { by, isFresh }])),
	};
	finishPages(run);

	if (wrong.length > 0) {
		await askAgain(run, commits);
	}

	return {
		text: [
			`${right.length} of ${real.length} statements hold.${decoys > 0 ? ` All ${decoys} with evidence that is not theirs were found.` : ' Nothing in the project was fit to test the audit with, so it was not tested.'}`,
			...(wrong.length > 0 ? ['', ...describeWrong(wrong, run.dir)] : []),
			'',
			describeResults(run),
		].join('\n'),
		isDone: wrong.length === 0,
	};
}
