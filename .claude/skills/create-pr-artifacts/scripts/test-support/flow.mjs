// Turns records that both commits would print into what a page takes, for the tests that draw data without running code.
import { listOf } from '../lib/pull-request/forms/checker.mjs';
import { readsOf, stagesOf } from '../lib/pull-request/forms/recorded.mjs';
import { followRecords, readStages, stageIds } from '../lib/runs/read-stages.mjs';
import { renderArchitecture } from '../render/architecture/architecture.mjs';
import { renderPipeline } from '../render/architecture/pipeline.mjs';
import { ARCHITECTURE } from './forms.mjs';
import { PULL } from './pull-request.mjs';

/**
 * What a stage prints on one commit.
 *
 * @typedef {{ out: object[], refused?: Record<string, string> }} Printed
 */

/** Reads what the stages of a commit print. A stage that is not named passes its input on. */
function sideOf({ key, inputs }, ids, printed) {
	const given = inputs.map(({ text }) => JSON.parse(text));
	const lines = ids.flatMap((id) => {
		const { out = given, refused } = printed[id] ?? {};

		return [
			`stage ${id}: ${JSON.stringify(out)}`,
			...(refused ? [`refused ${id}: ${JSON.stringify(refused)}`] : []),
		];
	});

	return readStages(lines.join('\n'), key, ids);
}

/** Follows the records of a form whose stages print what is given. */
export function followPrinted(data, { base = {}, head = {} }) {
	const stages = stagesOf(data);

	return followRecords(stages, {
		base: sideOf(data.recorded, stageIds(stages, 'base'), base),
		head: sideOf(data.recorded, stageIds(stages, 'head'), head),
	});
}

/**
 * Returns what a page takes of a run.
 *
 * @param {Record<string, any>} data The data of an architecture form.
 * @param {{ base?: Record<string, Printed>, head?: Record<string, Printed> }} printed What the stages print.
 * @returns {ReturnType<typeof renderPipeline>} The run.
 */
export function recordedOf(data, printed) {
	const { recorded } = data;

	return renderPipeline(PULL, {
		...recorded,
		reads: readsOf(data),
		services: listOf(recorded.services),
		stages: stagesOf(data),
		records: followPrinted(data, printed),
		runs: '3 times',
	});
}

/** What the stages of the complete form print: the commit after the change writes the total of one record as text. */
export const PRINTED = {
	head: {
		b: {
			out: [
				{ id: 'a1', total: 0 },
				{ id: 'a2', total: '1' },
			],
		},
	},
};

/**
 * Draws the architecture page of the complete form with its data.
 *
 * @param {Record<string, any>} [form] Another form.
 * @param {Partial<ReturnType<typeof renderPipeline>>} [changes] What to put in place of a part of the run.
 * @returns {string} HTML.
 */
export const drawWithData = (form = ARCHITECTURE, changes = {}) =>
	renderArchitecture(PULL, form, { ...recordedOf(ARCHITECTURE.data, PRINTED), ...changes });

/** One way through the data that leaves the boxes as they are, for a form that says itself what they hold. */
export const AS_GIVEN = {
	scenes: [{ label: 'x', start: '', fill: (data) => data, takes: () => true, tell: () => '', holds: () => '' }],
};
