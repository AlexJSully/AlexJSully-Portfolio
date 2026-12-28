// Builds the page that follows records through the stages of the changed code on both commits.
import { describeFlow, renderPipeline } from '../../render/pipeline.mjs';
import { CliError } from '../core/cli-error.mjs';
import { SIDES } from '../project/workspace.mjs';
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

/**
 * Builds the page.
 *
 * @param {import('./live.mjs').Live} live The prepared commits.
 * @param {Record<string, any>} data The filled-in form.
 * @returns {Promise<{ html: string, summary: string }>} The page, and what it comes to.
 * @throws {CliError} When the command does not print every stage, or both commits treat every record alike.
 */
export async function buildDataFlow(live, data) {
	const { title, command, services = [], stages } = data;
	const outcomes = await runCase(live, { title, command }, services);
	const [base, head] = SIDES.map((side) => readSide(outcomes[side], data, side));
	const records = followRecords(stages, { base, head });

	if (records.every(({ isAlike }) => isAlike)) {
		throw new CliError(
			'both commits treat every record alike. Add a record that the change treats differently, or skip this with the reason',
		);
	}

	return {
		html: renderPipeline(live.run, { ...data, services, files: data.files ?? [], records }),
		summary: describeFlow(records),
	};
}
