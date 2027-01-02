// Checks the answers to an audit, and finishes the pages of which every statement was approved.
import { rmSync } from 'node:fs';
import { askAgain, describeWaiting, describeWrong, finishPages, questionsOf } from '../audit/audit.mjs';
import { countRounds } from '../audit/correct.mjs';
import { auditFiles, auditId, readAnswers } from '../audit/questions.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { openCommits } from '../project/commits.mjs';
import { describeResults } from './describe-results.mjs';

/** How often other decoys are drawn when the audit would stay the same, which a small project can cause. */
const MAX_DRAWS = 10;

/** Refuses all answers when one of them approves a decoy, and asks again, with others where the project has some. */
async function requireReading(run, questions, answers, commits) {
	const missed = questions.filter(({ isDecoy }, index) => isDecoy && answers[index].isYes).length;

	if (missed === 0) {
		return;
	}

	const answered = auditId(questions);

	for (let draw = 0; draw < MAX_DRAWS; draw += 1) {
		run.audits = { ...run.audits, redone: (run.audits?.redone ?? 0) + 1 };

		if (auditId(await questionsOf(run, commits)) !== answered) {
			break;
		}
	}

	rmSync(auditFiles(run.dir).answers);
	await askAgain(run, commits);

	throw new CliError(
		`Nothing was approved. ${missed} of the answers ${missed === 1 ? 'is' : 'are'} yes to a statement whose evidence is about something else. Read the evidence of every statement, and do all of the audit again.\n\n${describeWaiting(run).join('\n')}`,
		EXIT.needsAudit,
	);
}

/**
 * Checks the answers to the audit of a run.
 *
 * @param {Record<string, any>} run The run, updated in place.
 * @param {object} [services] Replacements for what asks GitHub.
 * @returns {Promise<{ text: string, isDone: boolean }>} What to print, and whether no page waits any more.
 * @throws {CliError} When there is nothing to audit, a statement that was found wrong was not corrected, the answers are
 *     incomplete, or they approve a decoy.
 */
export async function audit(run, services = {}) {
	const isWaiting = Object.values(run.results ?? {}).some(({ status }) => status === 'draft');

	if (!isWaiting) {
		throw new CliError('No page waits for an audit. Run build first.', EXIT.usage);
	}

	const uncorrected = describeWrong(run);

	if (uncorrected.length > 0) {
		throw new CliError(uncorrected.join('\n'), EXIT.needsAudit);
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
	run.refuted = {
		...run.refuted,
		...Object.fromEntries(wrong.map(({ statement, reason }) => [statement.id, reason])),
	};
	run.wrongRounds = countRounds(
		run.wrongRounds,
		wrong.map(({ statement }) => statement.path),
	);
	finishPages(run);

	return {
		text: [
			`${right.length} of ${real.length} statements hold.${decoys > 0 ? ` All ${decoys} with evidence that is not theirs were found.` : ' Nothing in the project was fit to test the audit with, so it was not tested.'}`,
			'',
			describeResults(run),
		].join('\n'),
		isDone: wrong.length === 0,
	};
}
