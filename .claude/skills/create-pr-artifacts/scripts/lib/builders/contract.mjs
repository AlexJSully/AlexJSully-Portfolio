// Looks for what still uses the names that a change takes away, and draws the contract.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describeContract, renderContract } from '../../render/contract.mjs';
import { sideDir } from '../project/workspace.mjs';
import { findLeft } from '../pull-request/find-callers.mjs';

/** Returns whether an entry takes a name away. */
const isGone = ({ before, after, stillWorks }) => before && before.name !== after?.name && !stillWorks;

/**
 * Finds where the head commit still has each name that is gone, when its code is there to search.
 *
 * @param {{ dir: string }} run The run.
 * @param {{ entries: import('../../render/contract.mjs').Entry[] }} form The filled-in form.
 * @returns {{ measured: { left: ({ path: string, line: number }[] | null)[] }, summary: string }} The places for each entry,
 *     or `null` where nothing can be said, and what the contract asks of callers.
 */
export function measureContract({ dir }, { entries }) {
	const summary = describeContract(entries);

	if (!existsSync(join(dir, 'head.downloaded'))) {
		return { measured: { left: entries.map(() => null) }, summary };
	}

	const { left, isComplete } = findLeft(
		sideDir(dir, 'head'),
		entries.filter(isGone).map(({ before }) => before.name),
	);
	const places = entries.map((entry) => {
		// The page says by itself what the defining file still has the name for.
		const found = isGone(entry)
			? left[entry.before.name]?.filter(({ path }) => !entry.stillThere || path !== entry.before.file)
			: null;

		return found?.length > 0 || (found && isComplete) ? found : null;
	});

	return { measured: { left: places }, summary };
}

/**
 * Draws the contract.
 *
 * @param {Record<string, any>} pr What the page needs to know about the pull request.
 * @param {Record<string, any>} form The filled-in form.
 * @param {ReturnType<typeof measureContract>['measured']} measured What the record kept.
 * @returns {string} HTML.
 */
export function drawContract(pr, form, { left }) {
	const entries = form.entries.map((entry, index) => (left[index] ? { ...entry, left: left[index] } : entry));

	return renderContract(pr, { ...form, entries });
}
