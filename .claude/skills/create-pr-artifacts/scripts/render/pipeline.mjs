// Renders the way of real records through the stages of the changed code: a lane for each record on both commits, then what
// happens to each record that the two treat differently.
import { escapeHtml, fileUrl, inlineCode, plural, renderPage } from './page.mjs';
import { SITUATION_STYLE, renderAdded, renderServices } from './situation.mjs';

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

const STYLE = `
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;margin-bottom:12px;font-size:12px;color:var(--muted)}
.legend span{display:inline-flex;gap:6px;align-items:center}
.stages{margin:0;padding:0;list-style:none}
.stage,.lane-head{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr) minmax(0,1.1fr);gap:0 20px}
.lane-head{padding-bottom:4px;font-weight:600}
.stage>div{min-width:0}
.stage .about{padding:10px 0;border-top:1px solid var(--line)}
.stage .about strong{font-size:15px}
.stage .about p{font-size:13px;line-height:1.4}
.role{margin-left:6px;color:var(--muted);font-size:12px}
.where{font-size:12px;overflow-wrap:anywhere}
.lanes-of{display:grid;grid-template-columns:minmax(0,1fr) 74px;gap:8px;align-items:center;border-top:1px solid var(--line)}
.lanes-of small{color:var(--muted);font-variant-numeric:tabular-nums;line-height:1.3}
.lanes{display:grid;align-self:stretch;grid-template-columns:repeat(var(--lanes),minmax(0,30px));min-height:56px}
.names{min-height:0;font-size:12px;font-weight:600;text-align:center;font-variant-numeric:tabular-nums;color:var(--muted)}
.names .parts{color:var(--fg);text-decoration:underline;text-decoration-color:var(--accent);text-decoration-thickness:2px;text-underline-offset:3px}
.lane{position:relative;display:grid;place-items:center}
.lane::before{content:'';position:absolute;left:calc(50% - 1px);width:2px;top:0;bottom:0;background:var(--line)}
.lane.first::before,.lane--new::before{top:50%}.lane.ends::before{bottom:50%}.lane--absent::before{display:none}
.mark{position:relative;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--card);color:var(--muted);font:700 14px/1 system-ui,sans-serif}
.mark--altered{color:var(--accent)}.mark--new{color:var(--green)}.mark--refused{color:var(--red)}.mark--left{color:var(--amber)}
.mark sup{position:absolute;left:14px;top:-3px;font-size:11px;color:var(--fg)}
.mark--absent{width:9px;height:9px;border:1px solid var(--muted)}
.lane.parts{background:var(--amber-bg)}
.no-stage{padding:12px 0;color:var(--muted);font-size:13px;border-top:1px solid var(--line)}
.record+.record{margin-top:20px;padding-top:16px;border-top:1px solid var(--line)}
.record h3{margin-bottom:6px;font-size:15px}
.record table{table-layout:fixed}
.record thead th:first-child{width:22%}
.record th[scope=row]{font-weight:600}
.record td p+p{margin-top:2px}
.record tr.parts td{background:var(--amber-bg)}
.record code{overflow-wrap:anywhere}
.record .mark{display:inline-grid;vertical-align:middle;background:none}
.side-name{display:none}
@media (max-width:760px){
	.lane-head>:first-child{display:none}
	.stage,.lane-head{grid-template-columns:1fr 1fr;gap:0 12px}
	.stage .about{grid-column:1/-1;padding-bottom:4px}
	.stage .lanes-of{border-top:0;grid-template-columns:minmax(0,1fr)}
	.side-name{display:inline}
	.lanes:not(.names){min-height:30px}
	.mark{width:14px;height:14px;font-size:11px}
}
@media (max-width:480px){.record thead th:first-child{width:26%}.record :is(th,td){padding:6px}}
${SITUATION_STYLE}`;

/** Draws the sign of a step. */
const renderMark = (is, count = 1) =>
	`<i class="mark mark--${is}" aria-hidden="true">${STEPS[is][0]}${count > 1 ? `<sup>${count}</sup>` : ''}</i>`;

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
			isLast ? 'ends' : '',
			record.partsAt.includes(id) ? 'parts' : '',
		];

		return `<span class="${names.filter(Boolean).join(' ')}" title="${escapeHtml(`${index + 1}, ${record.name}: ${sayStep(step)}`)}">${renderMark(step.is, step.count)}</span>`;
	});
	const counts = countSteps(steps);
	const said = records.map((record, index) => `${record.name} ${sayStep(steps[index])}`).join(', ');

	return `<div class="lanes-of"><div class="lanes" role="img" aria-label="${escapeHtml(`${name}: ${said}`)}">${cells.join('')}</div><small><span class="side-name">${name}: </span>${counts.join('<br>')}</small></div>`;
}

/** Draws the stages with the lanes of both commits. */
function renderStages(run, { stages, records, ids }) {
	const numbers = `<div class="lanes names" aria-hidden="true">${records.map(({ isAlike }, index) => `<span${isAlike ? '' : ' class="parts"'}>${index + 1}</span>`).join('')}</div>`;
	const head = `<div class="lane-head"><div>Stage</div><div>Before${numbers}</div><div>After${numbers}</div></div>`;
	const rows = stages.map((stage) => {
		const { role, label, note, file, lines, only } = stage;
		const sha = only === 'base' ? run.baseSha : run.headSha;

		return `<li class="stage"><div class="about"><p><strong>${inlineCode(label)}</strong><span class="role">${ROLES[role]}</span></p><p>${inlineCode(note)}</p><a class="where" href="${fileUrl(run.repo, sha, file, lines)}">${escapeHtml(file)}</a></div>${renderLanes('base', stage, { records, ids })}${renderLanes('head', stage, { records, ids })}</li>`;
	});
	const legend = Object.entries(STEPS)
		.filter(([is]) =>
			records.some(({ base, head }) =>
				[base, head].some((side) => Object.values(side).some((step) => step.is === is)),
			),
		)
		.map(([is, [, words]]) => `<span>${renderMark(is)}${words}</span>`);

	return `<section class="card" style="--lanes:${records.length}"><h2>Where each record goes</h2><p class="legend">${legend.join('')}<span>Each number is a record. The underlined ones end up different.</span></p>${head}<ol class="stages">${rows.join('')}</ol></section>`;
}

/** Writes a field and its value. */
const code = (text) => `<code translate="no">${escapeHtml(text)}</code>`;

/** Says what a stage does to a record. */
function renderStep(step) {
	if (!step) {
		return '<span class="muted">No such stage</span>';
	}

	const { is, alters, reason, count } = step;
	const changes = alters.map(({ name, was, now }) => {
		if (was === null) {
			return `<p>${code(name)} is added: ${code(now)}</p>`;
		}

		return now === null
			? `<p>${code(name)} is dropped, was ${code(was)}</p>`
			: `<p>${code(name)}: ${code(was)} → ${code(now)}</p>`;
	});
	const often = count > 1 ? `, ${count} times` : '';

	return `<p>${renderMark(is)} ${STEPS[is][1]}${often}${reason ? `: ${escapeHtml(reason)}` : ''}</p>${changes.join('')}`;
}

/** Writes the fields of a record on one line. */
const renderFields = (fields) =>
	Object.entries(fields)
		.map(([name, value]) => code(`${name}: ${value}`))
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
	const ends =
		reaches('base') === reaches('head')
			? `${reaches('head')} reach the end, as many as before`
			: `${reaches('head')} reach the end, and ${reaches('base')} did before`;

	return `${parted.length} of ${plural(records.length, 'record')} ${parted.length === 1 ? 'is' : 'are'} treated differently; ${ends}`;
}

/**
 * Renders the way of the data.
 *
 * @param {Record<string, any>} run The run, which holds the pull request.
 * @param {{ title: string, summary: string, input: string, command: string, stages: Record<string, any>[], records: ReturnType<typeof import('../lib/runs/read-stages.mjs').followRecords>, services: object[], files: { path: string, text: string }[] }} content
 *     The filled-in form, with each record as both commits treat it.
 * @returns {string} HTML.
 */
export function renderPipeline(run, { title, summary, input, command, stages, records, services, files }) {
	const idsOf = (side) => stages.filter(({ only }) => !only || only === side).map(({ id }) => id);
	const ids = { base: idsOf('base'), head: idsOf('head') };
	const numbered = records.map((record, index) => ({ ...record, number: index + 1 }));
	const { parted = [], alike = [] } = Object.groupBy(numbered, ({ isAlike }) => (isAlike ? 'alike' : 'parted'));
	const show = (list) => list.map((record) => renderRecord(record, stages, record.number)).join('');

	return renderPage(run, {
		kind: 'Data flow',
		heading: title,
		summary,
		detail: `${describeFlow(records)}. ${input}`,
		style: STYLE,
		body: [
			renderStages(run, { stages, records, ids }),
			`<section class="card"><h2>What is different</h2><p class="muted legend">A stage that passes the record on as it is has no row. The marked ones let it out in another way than before.</p>${show(parted)}</section>`,
			alike.length > 0
				? `<section class="card"><details><summary>Show ${plural(alike.length, 'record')} that both commits treat alike</summary>${show(alike)}</details></section>`
				: '',
			renderServices(services, []),
			renderAdded(files),
		].join('\n'),
		notes: [
			`Recorded from \`${command}\` on both commits. Other records can go another way.`,
			'A stage shows what comes out of it, not everything that the code does inside it. A field that neither commit prints after a stage does not count as altered there.',
		],
	});
}
