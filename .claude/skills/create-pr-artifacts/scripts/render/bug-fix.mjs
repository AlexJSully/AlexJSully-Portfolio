// Renders a bug fix: what went wrong beside what happens now, why it happened, and what keeps it from coming back.
import { escapeHtml, fileUrl, inlineCode, plural } from './html.mjs';
import { renderLink } from './link.mjs';
import { LINES_STYLE, renderBeside, renderEdit } from './marked-lines.mjs';
import { describeCalls } from './network/say-calls.mjs';
import { renderPage } from './page.mjs';
import {
	SITUATION_STYLE,
	countRuns,
	cutOutputs,
	makingOf,
	markMadeUp,
	renderAdded,
	renderServices,
	renderWay,
} from './situation.mjs';
import { RECORDED } from './sources.mjs';

const STYLE = `
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:16px;align-items:start}
.sides+p{margin-top:12px}
.side{min-width:0;border:1px solid var(--line);border-top:4px solid var(--side);border-radius:8px;padding:12px}
.side--wrong{--side:var(--red)}.side--right{--side:var(--green)}
.side>h3{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin-bottom:8px;font-size:15px}
.side>h3 strong{color:var(--side)}
.side>h3 small{color:var(--muted);font-weight:400;font-size:12px}
.side img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:4px}
.side .lines{max-height:460px;overflow:auto}
.checks{display:grid;gap:3px;margin:0 0 10px;padding:0;list-style:none}
.checks li{display:grid;grid-template-columns:18px minmax(0,1fr)}
.checks b{color:var(--red)}.checks .met b{color:var(--green)}
.because{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:8px 24px;margin-bottom:12px}
.because h3{margin-bottom:2px}
.where{font-size:12px;overflow-wrap:anywhere}
.guard .lines{margin-top:8px}
.kept{display:grid;gap:8px;margin:0;padding:0;list-style:none}
${SITUATION_STYLE}${LINES_STYLE}`;

/** Links the lines of a place. */
function renderPlace(run, { file, lines, side }) {
	const { repo, baseSha, headSha } = run;
	const range = lines[0] === lines[1] ? `line ${lines[0]}` : `lines ${lines[0]} to ${lines[1]}`;

	return renderLink(
		run,
		fileUrl(repo, side === 'base' ? baseSha : headSha, file, lines),
		`${escapeHtml(file)}, ${range}`,
		'where',
	);
}

/** Lists what is right, with whether a commit meets it. */
function renderChecks(checks) {
	const rows = checks.map(
		({ say, isMet }) =>
			`<li class="${isMet ? 'met' : 'unmet'}"><b aria-hidden="true">${isMet ? '✓' : '✗'}</b><span><span class="sr">${isMet ? 'Yes: ' : 'No: '}</span>${inlineCode(say)}</span></li>`,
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
		? `<img src="${pictures[side]}" width="${pictures.width}" alt="${escapeHtml(`${title}, ${isBase ? 'before the change: wrong' : 'after the change: right'}`)}">`
		: output;
	const stuck = failed ? `<p class="muted">${inlineCode(`It stops at \`${failed.title}\`.`)}</p>` : '';

	return `<div class="side side--${isBase ? 'wrong' : 'right'}"><h3>${isBase ? 'Before' : 'After'} <strong>${isBase ? 'wrong' : 'right'}</strong><small>${sayRuns(item[side])}</small></h3>${renderChecks(item[side].checks)}${stuck}${shown}</div>`;
}

/** Renders one situation in which the fault showed. */
function renderCase(run, item, given, isFirst) {
	const { before, after } = cutOutputs(item.base.outcome.text, item.head.outcome.text);
	const output = renderBeside(before || '(nothing)', after || '(nothing)');
	const calls = item.compared?.differences.some((name) => name !== 'outcome')
		? `<p class="muted">${inlineCode(`Calls to other services: ${describeCalls(item.compared)}.`)}</p>`
		: '';

	return `<section class="card"${isFirst ? ` id="${RECORDED}"` : ''}><h2>${inlineCode(item.title)}</h2>${renderWay(item, run)}${markMadeUp(given, item)}<div class="sides">${renderSide('base', item, output.before)}${renderSide('head', item, output.after)}</div>${calls}</section>`;
}

/** Shows why it happened and what repairs it, as one edit when both are in one file. */
function renderCause(run, { cause, fix }) {
	const about = (heading, place) =>
		`<div><h3>${heading}</h3><p>${inlineCode(place.text)}</p><p>${renderPlace(run, place)}</p></div>`;
	const code =
		cause.file === fix.file
			? renderEdit(cause.code, fix.code)
			: `<div class="sides">${renderEdit(cause.code, cause.code)}${renderEdit(fix.code, fix.code)}</div>`;

	return `<section class="card"><h2>Why it happened, and what repairs it</h2><div class="because">${about('Why it happened', cause)}${about('What repairs it', fix)}</div>${code}</section>`;
}

/** Shows the test that fails if the fault comes back, or says that there is none. */
function renderGuard(run, guard) {
	const heading = 'What keeps it from coming back';

	return guard
		? `<section class="card guard"><h2>${heading}</h2><p>${inlineCode(guard.text)}</p><p>${renderPlace(run, guard)}</p>${renderEdit(guard.code, guard.code)}</section>`
		: `<section class="card"><h2>${heading}</h2><p><span class="chip chip--amber">No test</span> No test in this pull request fails if the fault comes back.</p></section>`;
}

/** Lists what was right before and still is. */
function renderKept(run, controls) {
	const rows = controls.map(
		(item) =>
			`<li><details><summary>${inlineCode(item.title)}</summary><p>${inlineCode(item.control)}</p>${renderWay(item, run)}${renderChecks(item.head.checks)}</details></li>`,
	);

	return rows.length > 0
		? `<section class="card"><h2>Still right on both commits</h2><ul class="kept">${rows.join('')}</ul></section>`
		: '';
}

/**
 * Renders a bug fix.
 *
 * @param {Record<string, any>} run The run, which holds the pull request.
 * @param {Record<string, any>} content The filled-in form, with the code of each place and what both commits did in each
 *     situation.
 * @returns {string} HTML.
 */
export function renderBugFix(run, { title, reported, cause, fix, guard, files, services, cases }) {
	const shown = cases.filter(({ control }) => !control);
	const isRare = shown.some(({ base }) => base.wrong < base.runs);
	const given = { services, files, scene: run.scene };

	return renderPage(run, {
		kind: 'Bug fix',
		heading: title,
		summary: reported,
		detail: `Played on both commits: ${plural(shown.length, 'situation')} that went wrong before and ${shown.length === 1 ? 'goes' : 'go'} right now.`,
		style: STYLE,
		body: [
			renderServices(services, cases),
			...shown.map((item, index) => renderCase(run, item, given, index === 0)),
			renderCause(run, { cause, fix }),
			renderGuard(run, guard),
			renderKept(
				run,
				cases.filter(({ control }) => control),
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
