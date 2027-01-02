// Holds a run's audit: opens it once the drafts are there, and turns each draft into a finished page when all that it
// states was approved.
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { plural } from '../../render/text/html.mjs';
import { CliError } from '../core/cli-error.mjs';
import { pageProblems, privateValueProblems } from '../core/text/guard.mjs';
import { drawRecord, fileNameOf } from '../records/draw.mjs';
import { keep, readKept, sumOf } from '../records/record.mjs';
import { describeCut } from './correct.mjs';
import { makeDecoys, mixIn } from './decoys.mjs';
import { auditFiles, writeEvidence, writeQuestions } from './questions.mjs';
import { collectStatements } from './statements.mjs';

/** What the statements of a run are kept as. */
const STATEMENTS = 'statements';

/** Returns the results that wait for an audit. */
const draftsOf = (results) => Object.entries(results).filter(([, { status }]) => status === 'draft');

/**
 * Returns why a page may not be published.
 *
 * @param {string} file The name or the path of its file.
 * @param {string} text What it holds.
 * @returns {string[]} The problems.
 */
export const problemsOf = (file, text) => (file.endsWith('.html') ? pageProblems(text) : privateValueProblems(text));

/** Reads the statements of a run, with the ones that wait for an answer. */
function readStated({ dir, results, stated, approved = {} }) {
	const { statements, pages } = readKept(dir, STATEMENTS, stated);
	const wanted = new Set(draftsOf(results).flatMap(([name]) => pages[name].statements));

	return {
		statements,
		pages,
		waiting: statements.filter(({ id }) => wanted.has(id) && !Object.hasOwn(approved, id)),
	};
}

/**
 * Lists the statements that an audit found wrong and that no build has changed since, each with its place in the data.
 *
 * @param {Record<string, any>} run The run.
 * @returns {string[]} Lines, none when every such statement was corrected.
 */
export function describeWrong(run) {
	const { refuted = {}, wrongRounds = {}, dir } = run;
	const wrong = readStated(run).waiting.filter(({ id }) => Object.hasOwn(refuted, id));

	return wrong.length === 0
		? []
		: [
				`Found wrong (${wrong.length}):`,
				...wrong.map(({ id, path, text }) =>
					[`- ${path}: "${text}"`, refuted[id], describeCut(path, wrongRounds[path] ?? 0)]
						.filter(Boolean)
						.join('\n  '),
				),
				`Correct or remove each in the data file, or name a better source for it, then run: build --run "${dir}". Never answer yes only to get on.`,
				'Keep every artifact. One is dropped only when what it exists to show is unproved, and never because of one sentence.',
			];
}

/**
 * Returns the questions of the audit that a run waits for, which are the same each time that they are asked for.
 *
 * @param {Record<string, any>} run The run.
 * @param {import('../project/commits.mjs').Commits} commits The two commits.
 * @returns {Promise<import('./questions.mjs').Question[]>} The questions, none when nothing waits.
 */
export async function questionsOf(run, commits) {
	const { statements, waiting } = readStated(run);
	const attempt = run.audits?.redone ?? 0;

	const decoys = await makeDecoys(waiting, statements, attempt, commits, run.change?.behaviours);

	return mixIn(waiting, decoys, attempt);
}

/** Says who approved the statements of a page. */
function describeAudit(approved, { statements, sources }) {
	const answers = statements.map((id) => approved[id]);

	return {
		by: [...new Set(answers.map(({ by }) => by))].join(', '),
		isFresh: answers.every(({ isFresh }) => isFresh),
		statements: statements.length,
		sources,
	};
}

/** Draws a page once more from its record, refuses it unless it is the draft to the last byte, and writes the final one. */
function finish(run, name, page) {
	const result = run.results[name];
	const record = readKept(run.dir, name, result.record);
	const draft = readFileSync(result.file, 'utf8');

	if (drawRecord(record) !== draft) {
		throw new CliError(`the draft of ${name} is not what its record gives. Run build again.`);
	}

	const file = join(run.dir, 'out', fileNameOf(name));
	const text = drawRecord(record, describeAudit(run.approved, page));
	const problems = problemsOf(file, text);

	if (problems.length > 0) {
		throw new CliError(`${name} was not finished, because it ${problems.join(', and ')}`);
	}

	const { video, sums = {} } = result;
	const kept = video && join(run.dir, 'out', basename(video));

	if (video && (!existsSync(video) || sumOf(readFileSync(video)) !== sums.video)) {
		throw new CliError(`the video of ${name} is not the one that build made. Run build again.`);
	}

	if (video && video !== kept) {
		copyFileSync(video, kept);
		rmSync(video);
	}

	writeFileSync(file, text);
	rmSync(result.file);
	run.results[name] = {
		...result,
		status: 'ready',
		file,
		...(video && { video: kept }),
		sums: { ...sums, file: sumOf(text) },
	};
}

/**
 * Finishes every draft of which each statement was approved.
 *
 * @param {Record<string, any>} run The run, updated in place.
 * @returns {string[]} The names of the pages that are finished now.
 * @throws {CliError} When a draft or a record was changed since `build` wrote it.
 */
export function finishPages(run) {
	const { pages } = readStated(run);
	const done = draftsOf(run.results)
		.map(([name]) => name)
		.filter((name) => pages[name].statements.every((id) => Object.hasOwn(run.approved ?? {}, id)));

	done.forEach((name) => finish(run, name, pages[name]));

	return done;
}

/**
 * Opens the audit of the drafts that a build made. A draft of which every statement was approved before is finished at
 * once, so that a build after a correction asks only about what changed.
 *
 * @param {Record<string, any>} run The run, updated in place.
 * @param {import('../pull-request/proofs/proofs.mjs').Entry[]} entries What the data states, with what proves it.
 * @param {import('../project/commits.mjs').Commits} commits The two commits.
 */
export async function openAudit(run, entries, commits) {
	const { dir } = run;
	const drafts = draftsOf(run.results).map(([name, result]) => {
		const record = readKept(dir, name, result.record);

		return {
			record,
			result,
			file: writeEvidence(dir, `${name}.json`, JSON.stringify(record.measured, null, 1)),
			text: readFileSync(result.file, 'utf8'),
		};
	});

	if (drafts.length === 0) {
		return;
	}

	run.stated = keep(dir, STATEMENTS, collectStatements(drafts, entries));
	finishPages(run);

	if (draftsOf(run.results).length > 0) {
		await askAgain(run, commits);
	}
}

/**
 * Writes the questions about what still waits.
 *
 * @param {Record<string, any>} run The run.
 * @param {import('../project/commits.mjs').Commits} commits The two commits.
 */
export async function askAgain(run, commits) {
	writeQuestions(run, await questionsOf(run, commits));
}

/**
 * Says how to do the audit that a run waits for.
 *
 * @param {Record<string, any>} run The run.
 * @returns {string[]} Lines, none when nothing waits.
 */
export function describeWaiting(run) {
	const drafts = draftsOf(run.results);

	if (drafts.length === 0) {
		return [];
	}

	const { pages, waiting } = readStated(run);
	const files = auditFiles(run.dir);
	const wrong = describeWrong(run);

	return [
		`Drafts (${drafts.length}), which nobody may see before their audit:`,
		...drafts.map(
			([name, { reason }]) =>
				`- ${name}: ${plural(pages[name].statements.length, 'statement')}${reason ? `; ${reason}` : ''}`,
		),
		'',
		...(wrong.length > 0 ? wrong : askFor(waiting, files, run.dir)),
	];
}

/** Says how to answer the questions that wait. */
function askFor(waiting, files, dir) {
	return [
		`Now audit them: ${plural(waiting.length, 'statement')} ${waiting.length === 1 ? 'waits' : 'wait'} for an answer. Read ${files.questions}, write ${files.answers} as it says, and run: audit --run "${dir}"`,
		'Let one agent that has not seen how the pages were written do it, when your host can start one, and give it nothing but that file. In a later round, continue with the same agent. The audit is part of the work, so never ask the user whether to do it.',
	];
}
