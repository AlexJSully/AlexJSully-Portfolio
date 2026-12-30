// Renders the way of synthetic records through the stages of the changed code: the story of each record, and a lane for each
// on both commits.
import { commandOn } from '../../lib/pull-request/forms/checker.mjs';
import { stageIds } from '../../lib/runs/read-stages.mjs';
import { renderSection } from '../parts/section.mjs';
import { SITUATION_STYLE, makingOf, renderAdded, renderServices } from '../parts/situation.mjs';
import { escapeHtml, fileUrl, inlineCode, plural } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';
import { fillBoxes } from './data-flow.mjs';
import { STEPS, STEP_STYLE, renderMark } from './record-steps.mjs';
import { STORY_STYLE, renderStory } from './start-to-end.mjs';

/** What each role is called. */
const ROLES = {
	source: 'Source',
	transform: 'Transform',
	filter: 'Filter',
	check: 'Check',
	join: 'Join',
	store: 'Store',
	sink: 'Sink',
};

const STYLE = `
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;margin:12px 0;font-size:13px;color:var(--muted)}
.legend span{display:inline-flex;gap:6px;align-items:center}
.stages{margin:0;padding:0;list-style:none}
.stage,.lane-head{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr) minmax(0,1.1fr);gap:0 20px}
.lane-head{padding-bottom:4px;font-weight:600}
.stage>div{min-width:0}
.stage .what{padding:10px 0;border-top:1px solid var(--line)}
.stage .what strong{font-size:15px}
.stage .what p{font-size:13px;line-height:1.4}
.role{margin-left:6px;color:var(--muted);font-size:13px}
.lanes-of{display:grid;grid-template-columns:minmax(0,1fr) 74px;gap:8px;align-items:center;border-top:1px solid var(--line)}
.lanes-of small{color:var(--muted);font-variant-numeric:tabular-nums;line-height:1.3}
.lanes{display:grid;align-self:stretch;grid-template-columns:repeat(var(--lanes),minmax(0,30px));min-height:56px}
.numbers{min-height:0;font-size:13px;font-weight:600;text-align:center;font-variant-numeric:tabular-nums;color:var(--muted)}
.numbers .parts{color:var(--fg);text-decoration:underline;text-decoration-color:var(--accent);text-decoration-thickness:2px;text-underline-offset:3px}
.lane{position:relative;display:grid;place-items:center}
.lane::before{content:'';position:absolute;left:calc(50% - 1px);width:2px;top:0;bottom:0;background:var(--edge)}
.lane.first::before,.lane--new::before{top:50%}.lane.last::before{bottom:50%}.lane--absent::before{display:none}
.lane.parts{background:var(--changed-bg)}
.no-stage{padding:12px 0;color:var(--muted);font-size:13px;border-top:1px solid var(--line)}
.commit{display:none}
@media (max-width:760px){
	.lane-head>:first-child{display:none}
	.stage,.lane-head{grid-template-columns:1fr 1fr;gap:0 12px}
	.stage .what{grid-column:1/-1;padding-bottom:4px}
	.stage .lanes-of{border-top:0;grid-template-columns:minmax(0,1fr)}
	.commit{display:inline}
	.lanes:not(.numbers){min-height:30px}
	.sign{width:14px;height:14px;font-size:13px}
}
${STEP_STYLE}${STORY_STYLE}${SITUATION_STYLE}`;

/** Says what happens to a record in a few words. */
const sayStep = ({ is, count }) => `${STEPS[is][1].toLowerCase()}${count > 1 ? `, ${count} times` : ''}`;

/** Says how many records a stage lets on, alters and refuses. */
function countSteps(steps) {
	const of = (...names) => steps.filter(({ is }) => names.includes(is)).length;
	const out = steps.reduce((sum, { count }) => sum + count, 0);

	return [
		`${out} out`,
		of('altered') && `${of('altered')} altered`,
		of('refused') && `${of('refused')} refused`,
		of('left') && `${of('left')} left out`,
	].filter(Boolean);
}

/** Draws the lanes of one commit at one stage. */
function renderLanes(side, { id }, { records, ids }) {
	const place = ids[side].indexOf(id);
	const name = side === 'base' ? 'Before' : 'After';

	if (place === -1) {
		return `<div class="no-stage">${name}: there is no such stage.</div>`;
	}

	const steps = records.map((record) => record[side][id]);
	const cells = records.map((record, index) => {
		const step = steps[index];
		const isLast = !ids[side].slice(place + 1).some((later) => record[side][later].is !== 'absent');
		const names = [
			`lane lane--${step.is}`,
			place === 0 ? 'first' : '',
			isLast ? 'last' : '',
			record.partsAt.includes(id) ? 'parts' : '',
		];

		return `<span class="${names.filter(Boolean).join(' ')}" data-tip="${escapeHtml(`${index + 1}, ${record.name}: ${sayStep(step)}`)}">${renderMark(step.is, step.count)}</span>`;
	});
	const counts = countSteps(steps);
	const said = records.map((record, index) => `${record.name} ${sayStep(steps[index])}`).join(', ');

	return `<div class="lanes-of"><div class="lanes" role="img" aria-label="${escapeHtml(`${name}: ${said}`)}">${cells.join('')}</div><small><span class="commit">${name}: </span>${counts.join('<br>')}</small></div>`;
}

/** Draws the stages with the lanes of both commits. */
function renderStages(run, { stages, records, ids }) {
	const numbers = `<div class="lanes numbers" aria-hidden="true">${records.map(({ isAlike }, index) => `<span${isAlike ? '' : ' class="parts"'}>${index + 1}</span>`).join('')}</div>`;
	const head = `<div class="lane-head"><div>Stage</div><div>Before${numbers}</div><div>After${numbers}</div></div>`;
	const rows = stages.map((stage) => {
		const { role, label, note, file, lines, only } = stage;
		const sha = only === 'base' ? run.baseSha : run.headSha;

		return `<li class="stage"><div class="what"><p><strong>${inlineCode(label)}</strong><span class="role">${ROLES[role]}</span></p>${note ? `<p>${inlineCode(note)}</p>` : ''}${renderLink(run, fileUrl(run.repo, sha, file, lines), escapeHtml(file), 'where')}</div>${renderLanes('base', stage, { records, ids })}${renderLanes('head', stage, { records, ids })}</li>`;
	});
	const legend = Object.entries(STEPS)
		.filter(([is]) =>
			records.some(({ base, head }) =>
				[base, head].some((side) => Object.values(side).some((step) => step.is === is)),
			),
		)
		.map(([is, [, words]]) => `<span>${renderMark(is)}${words}</span>`);

	return `<div style="--lanes:${records.length}"><p class="legend">${legend.join('')}<span>Each number is a record. The underlined ones are treated differently at some stage.</span></p>${head}<ol class="stages">${rows.join('')}</ol></div>`;
}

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
 * Renders the way of the records, as parts of a page.
 *
 * @param {Record<string, any>} run The run, which holds the pull request.
 * @param {{ inputs: Parameters<typeof renderStory>[0]['inputs'], reads: Parameters<typeof renderStory>[0]['reads'], command: import('../../lib/runs/run-case.mjs').Case['command'], key: string, stages: ReturnType<typeof import('../../lib/pull-request/forms/recorded.mjs').stagesOf>, records: ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>, runs: string, services: object[], files: { path: string, text: string }[] }} content
 *     The synthetic data, how it was sent through the code, and each record as both commits treat it.
 * @returns {{ comes: string, story: (labels: Map<string, string>) => string, fill: (data: object) => object, follows: string, lanes: string, added: string, style: string, notes: string[], making: import('../page/methods.mjs').Making }}
 *     What it comes to, the story of each record with the name of each box, what puts the data of one record into the boxes of
 *     the diagram, which record that is, the lanes, what was added to both commits to record it, its CSS, what a reader must
 *     know, and how it was made.
 */
export function renderPipeline(run, { inputs, reads, command, key, stages, records, runs, services, files }) {
	const ids = { base: stageIds(stages, 'base'), head: stageIds(stages, 'head') };
	const place = records.findIndex(({ isAlike }) => !isAlike);
	const followed = records[place];
	const isSame = typeof command === 'string';
	const ran = isSame
		? `Scripts ran \`${command}\` on both commits in turns`
		: `Scripts ran \`${commandOn(command, 'base')}\` on the commit before and \`${commandOn(command, 'head')}\` on the one after, in turns`;

	return {
		comes: `${describeFlow(records)}.`,
		story: (labels) => renderStory({ inputs, reads, stages, records, key, labels }),
		fill: (data) => fillBoxes(data, { record: followed, reads, key }),
		follows: `The boxes follow record ${place + 1}, \`${followed.name}\`. A line with − is gone or moved, and one with + is new or moved.`,
		lanes: renderSection(
			'Every record at every stage',
			`<p class="muted">What the run printed at each stage, for all records at once.</p>${renderStages(run, { stages, records, ids })}`,
		),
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
