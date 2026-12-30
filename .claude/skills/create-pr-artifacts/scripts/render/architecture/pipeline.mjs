// Renders the way of real records through the stages of the changed code: a lane for each record on both commits, then what
// happens to each record that the two treat differently.
import { stageIds } from '../../lib/runs/read-stages.mjs';
import { RECORDED } from '../page/sources.mjs';
import { renderFold, renderSection } from '../parts/section.mjs';
import { SITUATION_STYLE, makingOf, renderAdded, renderServices } from '../parts/situation.mjs';
import { escapeHtml, fileUrl, inlineCode, plural, renderMadeUp } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';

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

/** The sign of what happens to a record, and the words for it. */
const STEPS = {
	passed: ['●', 'Passes as it is'],
	altered: ['◆', 'Altered'],
	new: ['+', 'New here'],
	refused: ['✕', 'Refused'],
	left: ['−', 'Left out'],
	absent: ['', 'Not there'],
};

/** The most characters of a value that a page shows, and how many of them stand before the first that differs. */
const MAX_VALUE = 80;
const MAX_BEFORE = 20;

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
.sign{position:relative;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--card);color:var(--muted);font:700 14px/1 system-ui,sans-serif}
.sign--altered{color:var(--changed)}.sign--new{color:var(--new)}.sign--refused{color:var(--worse)}.sign--left{color:var(--removed)}
.sign sup{position:absolute;left:14px;top:-3px;font-size:13px;color:var(--fg)}
.sign--absent{width:9px;height:9px;border:1px solid var(--muted)}
.lane.parts{background:var(--changed-bg)}
.no-stage{padding:12px 0;color:var(--muted);font-size:13px;border-top:1px solid var(--line)}
.told{margin-top:20px;padding-top:16px;border-top:1px solid var(--line)}.told>p{margin-bottom:12px}
.record+.record{margin-top:20px;padding-top:16px;border-top:1px solid var(--line)}
.record h3{margin-bottom:6px;font-size:15px}
.record table{table-layout:fixed}
.record thead th:first-child{width:22%}
.record th[scope=row]{font-weight:600}
.record td p+p{margin-top:2px}
.record tr.parts td{background:var(--changed-bg)}
.record code{overflow-wrap:anywhere}
.record .sign{display:inline-grid;vertical-align:middle;background:none}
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
@media (max-width:480px){.record thead th:first-child{width:26%}.record :is(th,td){padding:6px}}
${SITUATION_STYLE}`;

/** Draws the sign of a step. */
const renderMark = (is, count = 1) =>
	`<i class="sign sign--${is}" aria-hidden="true">${STEPS[is][0]}${count > 1 ? `<sup>${count}</sup>` : ''}</i>`;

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

/** Writes a text as code. */
const code = (text) => `<code translate="no">${escapeHtml(text)}</code>`;

/** Shortens a value to the part that starts at a place. */
function shorten(value, from = 0) {
	const part = value.slice(from, from + MAX_VALUE);

	return `${from > 0 ? '…' : ''}${part}${from + MAX_VALUE < value.length ? '…' : ''}`;
}

/** Shortens two values to the same part, in which they differ. */
function shortenBoth(was, now) {
	const isLong = Math.max(was.length, now.length) > MAX_VALUE;
	let first = 0;

	while (first < was.length && was[first] === now[first]) {
		first += 1;
	}

	const from = isLong ? Math.max(0, first - MAX_BEFORE) : 0;

	return [shorten(was, from), shorten(now, from)];
}

/** Says what a stage does to a record. */
function renderStep(step) {
	if (!step) {
		return '<span class="muted">No such stage</span>';
	}

	const { is, alters, reason, count } = step;
	const changes = alters.map(({ name, was, now }) => {
		if (was === null) {
			return `<p>${code(name)} is added: ${code(shorten(now))}</p>`;
		}

		if (now === null) {
			return `<p>${code(name)} is dropped, was ${code(shorten(was))}</p>`;
		}

		const [before, after] = shortenBoth(was, now);

		return `<p>${code(name)}: ${code(before)} → ${code(after)}</p>`;
	});
	const often = count > 1 ? `, ${count} times` : '';

	return `<p>${renderMark(is)} ${STEPS[is][1]}${often}${reason ? `: ${escapeHtml(reason)}` : ''}</p>${changes.join('')}`;
}

/** Writes the fields of a record on one line. */
const renderFields = (fields) =>
	Object.entries(fields)
		.map(([name, value]) => code(`${name}: ${shorten(value)}`))
		.join(' ');

/** Shows what happens to one record on both commits. */
function renderRecord(record, stages, number) {
	const { name, base, head, partsAt, start } = record;
	const isPlain = ({ id }) =>
		!partsAt.includes(id) && [base[id], head[id]].every((step) => !step || step.is === 'passed');
	const told = stages.filter((stage) => !isPlain(stage));
	const rows = told.map(({ id, label }) => {
		const isPart = partsAt.includes(id);

		return `<tr${isPart ? ' class="parts"' : ''}><th scope="row">${inlineCode(label)}${isPart ? '<span class="sr">, comes out different</span>' : ''}</th><td>${renderStep(base[id])}</td><td>${renderStep(head[id])}</td></tr>`;
	});

	return `<div class="record"><h3>${number}. ${code(name)}</h3><p class="muted">Goes in as ${renderFields(start)}</p>${told.length === 0 ? '<p>Every stage passes it on as it is.</p></div>' : `<table><thead><tr><th scope="col">Stage</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`}`;
}

/** Says how the records of both commits compare. */
export function describeFlow(records) {
	const parted = records.filter(({ isAlike }) => !isAlike);
	const reaches = (side) => records.filter(({ end }) => end[side]).length;
	const [before, after] = [reaches('base'), reaches('head')];
	const ends = `${after} ${after === 1 ? 'reaches' : 'reach'} the end, ${before === after ? 'as many as before' : `and ${before} did before`}`;

	return `${parted.length} of ${plural(records.length, 'record')} ${parted.length === 1 ? 'is' : 'are'} treated differently; ${ends}`;
}

/**
 * Renders the way of recorded records, as a part of a page.
 *
 * @param {Record<string, any>} run The run, which holds the pull request.
 * @param {{ input: string, command: string, stages: ReturnType<typeof import('../../lib/pull-request/forms/recorded.mjs').stagesOf>, records: ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>, runs: string, services: object[], files: { path: string, text: string }[] }} content
 *     How the records were made, and each record as both commits treat it.
 * @returns {{ html: string, added: string, style: string, notes: string[], making: import('../page/methods.mjs').Making }} The
 *     section, what was added to both commits to record it, its CSS, what a reader must know, and how it was made.
 */
export function renderPipeline(run, { input, command, stages, records, runs, services, files }) {
	const ids = { base: stageIds(stages, 'base'), head: stageIds(stages, 'head') };
	const numbered = records.map((record, index) => ({ ...record, number: index + 1 }));
	const { parted = [], alike = [] } = Object.groupBy(numbered, ({ isAlike }) => (isAlike ? 'alike' : 'parted'));
	const show = (list) => list.map((record) => renderRecord(record, stages, record.number)).join('');
	const rest =
		alike.length > 0
			? renderFold(`${plural(alike.length, 'record')} that both commits treat alike`, show(alike), {
					isOpen: true,
				})
			: '';

	return {
		html: renderSection(
			'What happens to each record',
			`<p>${escapeHtml(describeFlow(records))}. ${inlineCode(input)}</p>${renderMadeUp('What each commit does with these records was recorded from a run of its code.')}${renderStages(run, { stages, records, ids })}<div class="told"><p class="muted">A stage that passes a record on as it is has no row. The marked ones let it out in another way than before.</p>${show(parted)}</div>${rest}`,
			{ id: RECORDED },
		),
		added: renderServices(services, []) + renderAdded(files),
		style: STYLE,
		notes: [
			`What happens to each record was recorded from \`${command}\` on both commits. The model made up the records and chose the stages. Other records can go another way.`,
			'A stage shows what comes out of it, not everything that the code does inside it. A field that neither commit prints after a stage does not count as altered there.',
		],
		making: makingOf(
			run,
			{ services, files, cases: [{ title: 'What happens to each record', command }] },
			`Scripts ran \`${command}\` on both commits in turns, ${runs} on each, and read each record after each stage. Every run of a commit gave the same.`,
		),
	};
}
