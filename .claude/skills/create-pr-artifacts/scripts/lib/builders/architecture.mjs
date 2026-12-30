// Sends synthetic records through the changed code of both commits where the data says how, and draws the architecture page.
import { isDeepStrictEqual } from 'node:util';
import { renderArchitecture } from '../../render/architecture/architecture.mjs';
import { describeFlow, renderPipeline } from '../../render/architecture/pipeline.mjs';
import { countRuns } from '../../render/parts/situation.mjs';
import { CliError } from '../core/cli-error.mjs';
import { RUN } from '../core/text/markers.mjs';
import { SIDES } from '../project/workspace.mjs';
import { commandOn, listOf } from '../pull-request/forms/checker.mjs';
import { JUDGES, readsOf, stagesOf } from '../pull-request/forms/recorded.mjs';
import { followRecords, readStages, stageIds } from '../runs/read-stages.mjs';
import { runCase } from '../runs/run-case.mjs';
import { requireTaken } from '../runs/stand-in.mjs';
import { findTypedResult } from '../runs/typed-results.mjs';

/** Reads the stages of one commit, which have to be the same in every run. */
function readSide(outcomes, { key, stages, command }, side) {
	const ids = stageIds(stages, side);
	const [first] = outcomes;
	const failed = outcomes.find(({ exit }) => exit !== 0);

	if (failed) {
		throw new CliError(
			`\`${command}\` ended with exit code ${failed.exit} on ${side}. Let it catch what a stage refuses, and print that. It printed:\n${failed.text.slice(0, 600)}`,
		);
	}

	const read = (outcome) => readStages(outcome.text, key, ids);
	const plain = (found) => JSON.stringify(ids.map((id) => [[...found[id].records], found[id].refused]));

	if (new Set(outcomes.map((outcome) => plain(read(outcome)))).size > 1) {
		throw new CliError(
			`\`${command}\` prints other records in every run on ${side}, such as a time or a random name. Leave such a field out, or fix its value`,
		);
	}

	return read(first);
}

/** Returns whether a record that a program printed is what its file holds. */
function isAsInFile(record, { name, text }, key) {
	if (record.text?.trim?.() === text.trim()) {
		return true;
	}

	try {
		return isDeepStrictEqual(record, { [key]: record[key], ...JSON.parse(text) });
	} catch (error) {
		if (!(error instanceof SyntaxError)) {
			throw error;
		}

		throw new CliError(`the first stage has to print the record "${name}" with its whole text in \`text\``);
	}
}

/** Refuses records at the first stage that are not those of the files, because the page shows the files as what goes in. */
function requireInputs({ records }, { inputs, key }, side) {
	const names = inputs.map(({ name }) => name);
	const other = [...records.keys()].find((name) => !names.includes(name));

	if (other !== undefined) {
		throw new CliError(
			`the first stage prints "${other}" on ${side}, which is the \`name\` of no record in \`inputs\``,
		);
	}

	for (const input of inputs) {
		const printed = records.get(input.name);

		if (!printed) {
			throw new CliError(`the first stage does not print the record "${input.name}" on ${side}`);
		}

		if (printed.count > 1 || !isAsInFile(printed.value, input, key)) {
			throw new CliError(
				`the first stage prints the record "${input.name}" on ${side} in another way than ${input.path} holds it. Print it as it is, and what the code makes of it at a later stage`,
			);
		}
	}
}

/** Refuses a check that lets every record through or none, because it proves neither what it finds nor that it works. */
function requireContrast(stages, records) {
	const isJudged = (id) =>
		SIDES.some((side) => {
			const found = new Set(records.map((record) => record[side][id]?.is));

			return ['refused', 'left'].some((is) => found.has(is)) && ['passed', 'altered'].some((is) => found.has(is));
		});
	const idle = stages.find(({ id, role }) => JUDGES.includes(role) && !isJudged(id));

	if (idle) {
		throw new CliError(
			`"${idle.label}" is a ${idle.role}, and on no commit does it let one record through and stop another. Add a synthetic record that differs in one thing. Read when the rule applies to a record before you do: one that it never looks at gets through as well`,
		);
	}
}

/** Sends the records through both commits. */
async function record(live, data) {
	const { command, key, inputs, services = [], reads = [], files = [] } = data.recorded;
	const stages = stagesOf(data);
	const taken = new Set();
	const outcomes = await runCase(live, { title: data.summary, command }, services, [], taken);

	requireTaken(services, taken);

	const [base, head] = SIDES.map((side) => {
		const found = readSide(outcomes[side], { key, stages, command: commandOn(command, side) }, side);

		requireInputs(found[stages[0].id], { inputs, key }, side);

		return found;
	});
	const typed = findTypedResult(
		[...files.map(({ text }) => text), ...SIDES.map((side) => commandOn(command, side))],
		[...inputs, ...reads].map(({ text }) => text),
		[base, head],
	);

	if (typed) {
		throw new CliError(
			`"${typed.value}", which comes out at "${typed.stage}", is written in the program that calls the project. Print only what the project's code returns. Where it is a setting that the project is given, put it into a file of \`reads\`, so that a reader sees it`,
		);
	}

	const records = followRecords(stages, { base, head });

	requireContrast(stages, records);

	if (records.every(({ isAlike }) => isAlike)) {
		throw new CliError(
			'both commits treat every record alike, so the page would show no difference. Read when the changed rule applies, and write a synthetic record that it applies to. When there is none, write {"skip": "the reason"} in place of `data`',
		);
	}

	return { records, runs: countRuns(SIDES.map((side) => ({ runs: outcomes[side].length }))) };
}

/** Returns whether a sentence of the page rests on the records. The program that prints them holds no sentence. */
const citesRecords = (form) =>
	JSON.stringify({ ...form, data: { ...form.data, recorded: undefined } }).includes(`[^${RUN}]`);

/**
 * Records what the code of both commits does with the synthetic records. Where that code may not run, the page has no data in
 * it, because nothing else says what the data becomes.
 *
 * @param {{ data: Record<string, any> }} form The filled-in form.
 * @param {() => Promise<import('./live.mjs').Live>} getLive Prepares the commits, which only records need.
 * @returns {Promise<{ measured: { recorded: Awaited<ReturnType<typeof record>> | null }, summary: string, isPartial: boolean }>}
 *     What a record keeps, what the records come to or why there are none, and whether another try could add them.
 * @throws {CliError} When the records show nothing or prove nothing, or when they are missing and a sentence rests on them.
 */
export async function measureArchitecture(form, getLive) {
	const { data } = form;
	const without = (reason, isPartial = false) => ({
		measured: { recorded: null },
		summary: `without a data diagram: ${reason}`,
		isPartial,
	});

	if (data.skip) {
		return without(data.skip);
	}

	let live;

	try {
		live = await getLive();
	} catch (error) {
		if (!(error instanceof CliError)) {
			throw error;
		}

		if (citesRecords(form)) {
			throw new CliError(
				`a sentence names [^${RUN}], and the records could not be followed: ${error.message}`,
				error.exitCode,
			);
		}

		return without(error.message, true);
	}

	const recorded = await record(live, data);

	return { measured: { recorded }, summary: describeFlow(recorded.records), isPartial: false };
}

/**
 * Draws the page.
 *
 * @param {Record<string, any>} pr What the page needs to know about the pull request.
 * @param {Record<string, any>} form The filled-in form.
 * @param {Awaited<ReturnType<typeof measureArchitecture>>['measured']} measured What the record kept.
 * @returns {string} HTML.
 */
export function drawArchitecture(pr, form, { recorded }) {
	if (!recorded) {
		const data = { skip: form.data.skip || 'Its code did not run.' };

		return renderArchitecture(pr, { ...form, data });
	}

	const { inputs, services, files, command, key } = form.data.recorded;

	return renderArchitecture(
		pr,
		form,
		renderPipeline(pr, {
			inputs,
			command,
			key,
			reads: readsOf(form.data),
			services: listOf(services),
			files: listOf(files),
			stages: stagesOf(form.data),
			...recorded,
		}),
	);
}
