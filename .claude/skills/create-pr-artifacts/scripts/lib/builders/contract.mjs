// Records what the code of a caller gives on both commits, looks for what still uses the names that a change takes away, and
// draws the contract.
import { existsSync } from 'node:fs';
import { describeContract, renderContract } from '../../render/contract/contract.mjs';
import { commitDir } from '../project/commits.mjs';
import { findLeft } from '../pull-request/find-callers.mjs';
import { playsOf } from '../runs/caller-runs.mjs';
import { runIfPossible } from './optional-run.mjs';
import { recordOutcomes } from './outcomes.mjs';

/** Returns whether an entry takes a name away. */
const isGone = ({ before, after, stillWorks }) => before && before.name !== after?.name && !stillWorks;

/** Finds where the head commit still has each name that is gone, or `null` where nothing can be said. */
function findPlaces({ dir }, entries) {
	const folder = commitDir(dir, 'head');

	if (!existsSync(folder)) {
		return entries.map(() => null);
	}

	const { left, isComplete } = findLeft(
		folder,
		entries.filter(isGone).map(({ before }) => before.name),
	);

	return entries.map((entry) => {
		// The page says by itself what the defining file still has the name for.
		const found = isGone(entry)
			? left[entry.before.name]?.filter(({ path }) => !entry.stillThere || path !== entry.before.file)
			: null;

		return found?.length > 0 || (found && isComplete) ? found : null;
	});
}

/**
 * Runs the code of a caller where the form says how, and finds where the head commit still has each name that is gone.
 *
 * @param {{ dir: string }} run The run.
 * @param {{ entries: import('../../render/contract/contract.mjs').Entry[] } & Record<string, any>} form The filled-in form.
 * @param {() => Promise<import('./live.mjs').Live>} getLive Prepares the commits, which only the code of a caller needs.
 * @returns {Promise<{ measured: { left: ({ path: string, line: number }[] | null)[], outcomes: (import('./outcomes.mjs').Outcome | null)[] }, summary: string, isPartial: boolean }>}
 *     The places and what came out for each entry, what the contract asks of callers, and whether another try could add what
 *     comes out.
 * @throws {import('../core/cli-error.mjs').CliError} When what comes out does not prove its entry.
 */
export async function measureContract(run, form, getLive) {
	const { entries } = form;
	const left = findPlaces(run, entries);
	const summary = describeContract(entries);
	const none = entries.map(() => null);

	if (entries.every(({ outcome }) => playsOf(outcome).length === 0)) {
		return { measured: { left, outcomes: none }, summary, isPartial: false };
	}

	const { live, reason } = await runIfPossible(getLive, {
		rest: { ...form, entries: entries.map((entry) => ({ ...entry, outcome: undefined })) },
		missing: 'the code of a caller could not be run',
	});

	return live
		? { measured: { left, outcomes: await recordOutcomes(live, form) }, summary, isPartial: false }
		: {
				measured: { left, outcomes: none },
				summary: `${summary}; without what comes out: ${reason}`,
				isPartial: true,
			};
}

/**
 * Draws the contract.
 *
 * @param {Record<string, any>} pr What the page needs to know about the pull request.
 * @param {Record<string, any>} form The filled-in form.
 * @param {Awaited<ReturnType<typeof measureContract>>['measured']} measured What the record kept.
 * @returns {string} HTML.
 */
export function drawContract(pr, form, { left, outcomes }) {
	const entries = form.entries.map((entry, index) => ({
		...entry,
		...(left[index] && { left: left[index] }),
		recorded: outcomes[index],
	}));

	return renderContract(pr, { ...form, entries });
}
