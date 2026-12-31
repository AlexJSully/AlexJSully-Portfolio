// Renders a bug fix: what went wrong beside what happens now, why it happened, and what keeps it from coming back.
import { withoutBackticks } from '../lib/core/text/code-span.mjs';
import { findData } from '../lib/pull-request/forms/fault-data.mjs';
import { sayOpposite } from '../lib/runs/judge-run.mjs';
import { renderChip } from './colours/chip.mjs';
import { describeCalls } from './network/say-calls.mjs';
import { renderPage } from './page/page.mjs';
import { RECORDED } from './page/sources.mjs';
import { renderFold, renderSection } from './parts/section.mjs';
import {
	SITUATION_STYLE,
	countRuns,
	cutOutputs,
	makingOf,
	markSynthetic,
	renderAdded,
	renderServices,
	renderWay,
} from './parts/situation.mjs';
import { SYNTHETIC, escapeHtml, fileUrl, inlineCode, plural } from './text/html.mjs';
import { renderLink } from './text/link.mjs';
import { LINES_STYLE, placeOfText, renderAround, renderBeside, renderEdit } from './text/marked-lines.mjs';

const STYLE = `
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:16px;align-items:start}
.sides+p,p+.sides{margin-top:12px}
.side{min-width:0;border:1px solid var(--line);border-top:4px solid var(--side);border-radius:8px;padding:12px}
.side--wrong{--side:var(--worse)}.side--right{--side:var(--better)}
.side>h3{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin-bottom:8px;font-size:15px}
.side>h3 strong{color:var(--side)}
.side>h3 small{color:var(--muted);font-weight:400;font-size:13px}
.side img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:4px}
.side .lines{grid-template-columns:minmax(0,1fr);max-height:460px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.goes-in{margin:12px 0}
.goes-in h3{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;margin-bottom:4px;font-size:15px}
.goes-in h3 small{color:var(--muted);font-weight:400;font-size:13px}
.goes-in .lines{grid-template-columns:minmax(0,1fr);margin-top:8px;max-height:420px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.checks{display:grid;gap:3px;margin:0 0 10px;padding:0;list-style:none}
.checks li{display:grid;grid-template-columns:18px minmax(0,1fr)}
.checks b{color:var(--worse)}.checks .met b{color:var(--better)}
.because{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:8px 24px;margin-bottom:12px}
.because h3{margin-bottom:2px}
.guard .lines{margin-top:8px}
.kept{display:grid;gap:8px;margin:0;padding:0;list-style:none}
${SITUATION_STYLE}${LINES_STYLE}`;

/** Names the lines of a place. */
const sayPlace = ({ file, lines: [first, last] }) =>
	`${file}, ${first === last ? `line ${first}` : `lines ${first} to ${last}`}`;

/** Links the lines of a place. */
function renderPlace(run, { file, lines, side }) {
	const { repo, baseSha, headSha } = run;

	return renderLink(
		run,
		fileUrl(repo, side === 'base' ? baseSha : headSha, file, lines),
		escapeHtml(sayPlace({ file, lines })),
		'where',
	);
}

/** Lists what a commit does, right or wrong, for each thing that is right. */
function renderChecks(checks) {
	const rows = checks.map(
		({ say, isMet }) =>
			`<li class="${isMet ? 'met' : 'unmet'}"><b aria-hidden="true">${isMet ? '✓' : '✗'}</b><span><span class="sr">${isMet ? 'Right: ' : 'Wrong: '}</span>${inlineCode(isMet ? say : sayOpposite(say))}</span></li>`,
	);

	return `<ul class="checks">${rows.join('')}</ul>`;
}

/** Says in how many runs a commit was wrong or right. */
function sayRuns({ wrong, runs }) {
	return wrong === 0 || wrong === runs ? `in all ${runs} runs` : `in ${wrong} of ${runs} runs`;
}

/** Shows what one commit did: a picture of the page, or what came out. */
function renderSide(side, { title, pictures, ...item }, output) {
	const isBase = side === 'base';
	const { failed } = item[side].outcome;
	const shown = pictures
		? `<img src="${pictures[side]}" width="${pictures.width}" alt="${escapeHtml(`${withoutBackticks(title)}, ${isBase ? 'before the change: wrong' : 'after the change: right'}`)}">`
		: output;
	const stuck = failed ? `<p class="muted">${inlineCode(`It stops at \`${failed.title}\`.`)}</p>` : '';

	return `<div class="side side--${isBase ? 'wrong' : 'right'}"><h3>${isBase ? 'Before' : 'After'} <strong>${isBase ? 'wrong' : 'right'}</strong><small>${sayRuns(item[side])}</small></h3>${renderChecks(item[side].checks)}${stuck}${shown}</div>`;
}

/** Shows the data that goes into a situation, and what in it matters, or why no data decides it. */
function renderData(given, item) {
	const { data, title } = item;

	if (!data) {
		return '';
	}

	if (data.skip) {
		return `<p><strong>No data decides it:</strong> ${inlineCode(data.skip)}</p>`;
	}

	const { name, path, text } = findData(given, item);
	const lines = renderAround(text, data.look, {
		name: `What goes in: ${withoutBackticks(title)}`,
		place: path ? { path } : placeOfText(text),
	});

	return `<div class="goes-in"><h3>What goes in <code translate="no">${escapeHtml(name)}</code> ${SYNTHETIC}<small>the same on both commits</small></h3><p>${inlineCode(data.text)}</p>${lines}</div>`;
}

/** Renders one situation in which the fault showed. */
function renderCase(run, item, given, isFirst) {
	const { before, after } = cutOutputs(item.base.outcome.text, item.head.outcome.text);
	const output = renderBeside(before || '(nothing)', after || '(nothing)', {
		name: item.title,
		before: placeOfText(before),
		after: placeOfText(after),
	});
	const calls = item.compared?.differences.some((name) => name !== 'outcome')
		? `<p class="muted">${inlineCode(`Calls to other services: ${describeCalls(item.compared)}.`)}</p>`
		: '';

	// The data carries the same tag itself.
	const marked = item.data?.from ? '' : markSynthetic(given, item);

	return renderSection(
		inlineCode(item.title),
		`${renderWay(item, run)}${marked}${renderData(given, item)}<p><strong>Expected:</strong> ${inlineCode(item.expect.why)}</p><div class="sides">${renderSide('base', item, output.before)}${renderSide('head', item, output.after)}</div>${calls}`,
		{ id: isFirst ? RECORDED : undefined },
	);
}

/** Returns where the code of a place is from. */
const codePlace = ({ file, side, lines }) => ({ path: file, side: side ?? 'head', line: lines[0] });

/** Renders the code of a place, in which nothing is marked as changed. */
const renderSame = (place) =>
	renderEdit(place.code, place.code, { name: sayPlace(place), before: codePlace(place), after: codePlace(place) });

/** Shows why it happened and what repairs it, as one edit when both are one stretch of a file. */
function renderCause(run, { cause, fix, isOneStretch }) {
	const about = (heading, place) =>
		`<div><h3>${heading}</h3><p>${inlineCode(place.text)}</p><p>${renderPlace(run, place)}</p></div>`;
	const code = isOneStretch
		? renderEdit(cause.code, fix.code, { before: codePlace(cause), after: codePlace(fix) })
		: `<div class="sides">${renderSame(cause)}${renderSame(fix)}</div>`;

	return renderSection(
		'Why it happened, and what repairs it',
		`<div class="because">${about('Why it happened', cause)}${about('What repairs it', fix)}</div>${code}`,
	);
}

/** Shows the test that fails if the fault comes back, or says that there is none. */
function renderGuard(run, guard) {
	const heading = 'What keeps it from coming back';

	return guard
		? renderSection(
				heading,
				`<p>${inlineCode(guard.text)}</p><p>${renderPlace(run, guard)}</p>${renderSame(guard)}`,
				{ className: 'guard' },
			)
		: renderSection(
				heading,
				`<p>${renderChip('attention', 'No test')} No test in this pull request fails if the fault comes back.</p>`,
			);
}

/** Lists what was right before and still is. */
function renderKept(run, controls, given) {
	const rows = controls.map(
		(item) =>
			`<li>${renderFold(inlineCode(item.title), `<p>${inlineCode(item.control)} ${inlineCode(item.expect.why)}</p>${renderWay(item, run)}${renderData(given, item)}${renderChecks(item.head.checks)}`, { isOpen: true })}</li>`,
	);

	return rows.length > 0
		? renderSection('Still right on both commits', `<ul class="kept">${rows.join('')}</ul>`)
		: '';
}

/**
 * Renders a bug fix.
 *
 * @param {Record<string, any>} run The run, which holds the pull request.
 * @param {Record<string, any>} content The filled-in form, with the code of each place, what both commits did in each
 *     situation, and in `isOneStretch` whether the cause and the fix are the same lines before and after.
 * @returns {string} HTML.
 */
export function renderBugFix(run, { title, reported, cause, fix, isOneStretch, guard, files, services, cases }) {
	const shown = cases.filter(({ control }) => !control);
	const isRare = shown.some(({ base }) => base.wrong < base.runs);
	const given = { services, files, scene: run.scene };

	return renderPage(run, {
		kind: 'Bug fix',
		heading: title,
		summary: reported,
		detail: `Run on both commits: ${plural(shown.length, 'situation')} that went wrong before and ${shown.length === 1 ? 'comes' : 'come'} out as expected after.`,
		style: STYLE,
		body: [
			renderServices(services, cases),
			...shown.map((item, index) => renderCase(run, item, given, index === 0)),
			renderCause(run, { cause, fix, isOneStretch }),
			renderGuard(run, guard),
			renderKept(
				run,
				cases.filter(({ control }) => control),
				given,
			),
			renderAdded(files),
		].join('\n'),
		notes: [
			'Only these situations were played. Others with the same cause were not.',
			...(isRare
				? [
						'The fault does not show in every run, so a few runs without it do not prove that it is gone for good.',
					]
				: []),
		],
		making: makingOf(
			run,
			{ services, files, cases },
			`Scripts played ${plural(cases.length, 'situation')} on both commits in turns, ${countRuns(cases.flatMap(({ base, head }) => [base, head]))} on each, and compared what came out with what the model wrote down as right.`,
		),
	});
}
