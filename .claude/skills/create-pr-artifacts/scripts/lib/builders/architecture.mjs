// Builds the architecture page, and follows records through the changed code of both commits where its data says how.
import { renderArchitecture } from '../../render/architecture.mjs';
import { describeFlow, renderPipeline } from '../../render/pipeline.mjs';
import { CliError } from '../core/cli-error.mjs';
import { SIDES } from '../project/workspace.mjs';
import { stagesOf } from '../pull-request/forms/recorded.mjs';
import { followRecords, readStages } from '../runs/read-stages.mjs';
import { runCase } from '../runs/run-case.mjs';

/** Reads the stages of one commit, which have to be the same in every run. */
function readSide(outcomes, { key, stages, command }, side) {
	const ids = stages.filter(({ only }) => !only || only === side).map(({ id }) => id);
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

/** Follows the records through both commits, and returns their section of the page with what it comes to. */
async function record(live, data) {
	const { command, key, input, services = [], files = [] } = data.recorded;
	const stages = stagesOf(data);
	const outcomes = await runCase(live, { title: data.summary, command }, services);
	const [base, head] = SIDES.map((side) => readSide(outcomes[side], { key, stages, command }, side));
	const records = followRecords(stages, { base, head });

	if (records.every(({ isAlike }) => isAlike)) {
		throw new CliError(
			'both commits treat every record alike. Add a record that the change treats differently, or skip `recorded` with the reason',
		);
	}

	return {
		section: renderPipeline(live.run, { input, command, stages, records, services, files }),
		summary: describeFlow(records),
	};
}

/**
 * Builds the page. Records that cannot be followed are left out of it, because the diagrams hold without them.
 *
 * @param {Record<string, any>} run The run, with the look of the page.
 * @param {Record<string, any>} form The filled-in form.
 * @param {() => Promise<import('./live.mjs').Live>} getLive Prepares the commits, which only records need.
 * @returns {Promise<{ html: string, summary: string | null, isPartial: boolean }>} The page, what the records come to or why
 *     they are left out, and whether another try could add them.
 */
export async function buildArchitecture(run, form, getLive) {
	const { data } = form;
	const page = (summary, isPartial = false, section = undefined) => ({
		html: renderArchitecture(run, form, section),
		summary,
		isPartial,
	});

	if (data.skip) {
		return page(`without a data diagram: ${data.skip}`);
	}

	if (!data.recorded || data.recorded.skip) {
		return page(data.recorded ? `without recorded records: ${data.recorded.skip}` : null);
	}

	try {
		const { section, summary } = await record(await getLive(), data);

		return page(summary, false, section);
	} catch (error) {
		if (!(error instanceof CliError)) {
			throw error;
		}

		return page(`without recorded records: ${error.message}`, true);
	}
}
