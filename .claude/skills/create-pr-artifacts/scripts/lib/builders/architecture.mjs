// Follows records through the changed code of both commits where the data says how, and draws the architecture page.
import { renderArchitecture } from '../../render/architecture/architecture.mjs';
import { describeFlow, renderPipeline } from '../../render/architecture/pipeline.mjs';
import { countRuns } from '../../render/parts/situation.mjs';
import { CliError } from '../core/cli-error.mjs';
import { RUN } from '../core/text/markers.mjs';
import { SIDES } from '../project/workspace.mjs';
import { stagesOf } from '../pull-request/forms/recorded.mjs';
import { followRecords, readStages, stageIds } from '../runs/read-stages.mjs';
import { runCase } from '../runs/run-case.mjs';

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

/** Follows the records through both commits. */
async function record(live, data) {
	const { command, key, services = [] } = data.recorded;
	const stages = stagesOf(data);
	const outcomes = await runCase(live, { title: data.summary, command }, services);
	const [base, head] = SIDES.map((side) => readSide(outcomes[side], { key, stages, command }, side));
	const records = followRecords(stages, { base, head });

	if (records.every(({ isAlike }) => isAlike)) {
		throw new CliError(
			'both commits treat every record alike. Add a record that the change treats differently, or skip `recorded` with the reason',
		);
	}

	return { records, runs: countRuns(SIDES.map((side) => ({ runs: outcomes[side].length }))) };
}

/** Returns whether a sentence of the page rests on the records. The program that prints them holds no sentence. */
const citesRecords = (form) =>
	JSON.stringify({ ...form, data: { ...form.data, recorded: undefined } }).includes(`[^${RUN}]`);

/**
 * Records what the page shows beside its diagrams. Records that cannot be followed are left out of it, because the diagrams
 * hold without them, unless a sentence names them as its source.
 *
 * @param {{ data?: Record<string, any> }} form The filled-in form.
 * @param {() => Promise<import('./live.mjs').Live>} getLive Prepares the commits, which only records need.
 * @returns {Promise<{ measured: { recorded: Awaited<ReturnType<typeof record>> | null }, summary: string | null, isPartial: boolean }>}
 *     What a record keeps, what the records come to or why they are left out, and whether another try could add them.
 * @throws {CliError} When the records cannot be followed and a sentence rests on them.
 */
export async function measureArchitecture(form, getLive) {
	const { data } = form;
	const without = (summary, isPartial = false) => ({ measured: { recorded: null }, summary, isPartial });

	if (data.skip) {
		return without(`without a data diagram: ${data.skip}`);
	}

	if (!data.recorded || data.recorded.skip) {
		return without(data.recorded ? `without recorded records: ${data.recorded.skip}` : null);
	}

	try {
		const recorded = await record(await getLive(), data);

		return { measured: { recorded }, summary: describeFlow(recorded.records), isPartial: false };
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

		return without(`without recorded records: ${error.message}`, true);
	}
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
		return renderArchitecture(pr, form);
	}

	const { input, command, services = [], files = [] } = form.data.recorded;
	const stages = stagesOf(form.data);

	return renderArchitecture(pr, form, renderPipeline(pr, { input, command, stages, services, files, ...recorded }));
}
