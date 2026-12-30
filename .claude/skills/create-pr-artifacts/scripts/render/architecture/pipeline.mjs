// Turns a run of synthetic records through the stages of the changed code into what a page shows of it: the way of each record
// for the diagram, and the same as text.
import { commandOn } from '../../lib/pull-request/forms/checker.mjs';
import { renderChip } from '../colours/chip.mjs';
import { SITUATION_STYLE, makingOf, renderAdded, renderServices } from '../parts/situation.mjs';
import { escapeHtml, plural } from '../text/html.mjs';
import { fillBoxes } from './data-flow.mjs';
import { COMMITS, STEP_STYLE, renderStrip, sayWay } from './record-steps.mjs';
import { STORY_STYLE, outcomesOf, renderHere, renderRead, renderStory, renderWhy } from './start-to-end.mjs';

const STYLE = `${STEP_STYLE}${STORY_STYLE}${SITUATION_STYLE}`;

/** Says how the records of both commits compare. */
export function describeFlow(records) {
	const parted = records.filter(({ isAlike }) => !isAlike);
	const reaches = (side) => records.filter((record) => record.reaches[side]).length;
	const [before, after] = [reaches('base'), reaches('head')];
	const ends = `${after} ${after === 1 ? 'reaches' : 'reach'} the end, ${before === after ? 'as many as before' : `and ${before} did before`}`;

	return `${parted.length} of ${plural(records.length, 'record')} ${parted.length === 1 ? 'is' : 'are'} treated differently; ${ends}`;
}

/** Returns the situations that repeat the run: one, or one for each commit where the two need another command. */
const casesOf = (command) =>
	typeof command === 'string'
		? [{ title: 'What happens to each record', command }]
		: [
				{ title: 'What happens to each record, on the commit before', command: command.before },
				{ title: 'What happens to each record, on the commit after', command: command.after },
			];

/**
 * The way of one record, for the diagram.
 *
 * @typedef {object} Scene
 * @property {string} label What picks it, as HTML.
 * @property {string} start What it is and how far it gets, as HTML.
 * @property {(data: object) => object} fill Puts what happens to it into the boxes of the diagram, and it on the arrows.
 * @property {(step: import('./walk.mjs').Step) => boolean} takes Whether a step has to do with it.
 * @property {(step: import('./walk.mjs').Step) => string} tell What happens to it in a step, as HTML.
 * @property {(box: string) => string} holds What happens to it at a box, as HTML.
 */

/** Returns the way of one record, for the diagram. */
function sceneOf({ record, input, outcomes }, index, { stages, reads }) {
	const isThere = (box) => COMMITS.some(({ side }) => (record[side][box]?.is ?? 'absent') !== 'absent');
	const holds = (box) => {
		const outcome = outcomes.get(box);

		return outcome
			? renderHere(record.name, outcome.label, outcome.html)
			: reads
					.filter((read) => read.box === box)
					.map(renderRead)
					.join('');
	};
	const name = `<code translate="no">${escapeHtml(record.name)}</code>`;
	const compared = record.isAlike ? renderChip('fact', 'The same') : renderChip('changed', 'Treated differently');
	const [first] = outcomes.values();

	return {
		label: `<b>${index + 1}</b> ${name}<span class="sr">: ${sayWay(record, stages)}. </span>${COMMITS.map((commit) => renderStrip(record, stages, commit)).join('')}${compared}`,
		start: `<h3>${name}: ${sayWay(record, stages)}</h3>${renderWhy(input)}${input ? `<p><strong>All of it</strong></p>${first.html[0]}` : ''}`,
		fill: (data) => fillBoxes(data, { record, outcomes, reads, stages, number: index + 1 }),
		takes: ({ from, to }) => (outcomes.has(to) ? isThere(to) : !outcomes.has(from) || isThere(from)),
		tell: ({ from, to }) =>
			[from, to]
				.filter((box) => box === to || !outcomes.has(box))
				.map(holds)
				.join(''),
		holds,
	};
}

/**
 * Renders the way of the records, as parts of a page. Those that the commits treat differently come first.
 *
 * @param {Record<string, any>} run The run, which holds the pull request.
 * @param {{ inputs: { name: string, path: string, text: string, why: string, lacks?: string[] }[], reads: { box: string, label: string, path: string, text: string, why: string, only?: 'base' | 'head' }[], command: import('../../lib/runs/run-case.mjs').Case['command'], key: string, stages: ReturnType<typeof import('../../lib/pull-request/forms/recorded.mjs').stagesOf>, records: ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>, runs: string, services: object[], files: { path: string, text: string }[] }} content
 *     The synthetic data, how it was sent through the code, and each record as both commits treat it.
 * @returns {{ comes: string, scenes: Scene[], story: string, added: string, style: string, notes: string[], making: import('../page/methods.mjs').Making }}
 *     What it comes to, the way of each record for the diagram and as text, what was added to both commits to record it, its
 *     CSS, what a reader must know, and how it was made.
 */
export function renderPipeline(run, { inputs, reads, command, key, stages, records, runs, services, files }) {
	const told = [...records]
		.sort((one, other) => Number(one.isAlike) - Number(other.isAlike))
		.map((record) => {
			const input = inputs.find(({ name }) => name === record.name);

			return { record, input, outcomes: outcomesOf(record, input, { stages, key }) };
		});
	const isSame = typeof command === 'string';
	const ran = isSame
		? `Scripts ran \`${command}\` on both commits in turns`
		: `Scripts ran \`${commandOn(command, 'base')}\` on the commit before and \`${commandOn(command, 'head')}\` on the one after, in turns`;

	return {
		comes: `${describeFlow(records)}.`,
		scenes: told.map((item, index) => sceneOf(item, index, { stages, reads })),
		story: renderStory({ told, reads, stages }),
		added: renderServices(services, []) + renderAdded(files),
		style: STYLE,
		notes: [
			'The records are synthetic. Other records can go another way.',
			'A stage shows what comes out of it, not everything that the code does inside it. A field that neither commit prints after a stage does not count as altered there.',
			...(isSame ? [] : ['Each commit was run with a command of its own.']),
		],
		making: makingOf(
			run,
			{ services, files: [...inputs, ...reads, ...files], cases: casesOf(command) },
			`${ran}, ${runs} on each, and read each record after each stage. Every run of a commit gave the same.`,
		),
	};
}
