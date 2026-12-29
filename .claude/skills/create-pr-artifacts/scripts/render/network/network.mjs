// Renders the network calls of both commits: what differs in words and figures, then every call on one scale of time.
import { sentOf } from '../../lib/runs/compare-runs.mjs';
import { MAX_SENT } from '../../lib/runs/stand-in.mjs';
import { LINES_STYLE, renderEdit } from '../marked-lines.mjs';
import { escapeHtml, inlineCode, plural, renderPage } from '../page.mjs';
import { SITUATION_STYLE, cutOutputs, renderAdded, renderServices, renderWay } from '../situation.mjs';
import { nameAddresses } from './address.mjs';
import { describeCalls, listFigures } from './say-calls.mjs';
import { WATERFALL_STYLE, chooseScale, renderWaterfall } from './waterfall.mjs';

/** The most calls whose content is shown because it differs. */
const MOST_SENT = 4;

const STYLE = `
.case h2{margin:0;font-size:18px;text-wrap:balance}
.said{margin:2px 0 0;font-size:15px}
.tiles{display:flex;flex-wrap:wrap;gap:8px 28px;margin:0 0 14px;padding:0;list-style:none}
.tiles small{display:block;color:var(--muted);font-size:12px}
.tiles span{font-size:19px;font-weight:600;font-variant-numeric:tabular-nums}
.tiles s{color:var(--muted);font-weight:400;text-decoration:none}
.result{margin-top:16px}
.result h3{margin-bottom:6px}
.signs{margin-top:10px;font-size:12px;color:var(--muted)}
.full li{margin:4px 0;overflow-wrap:anywhere}
.kept{margin:0 0 14px;font-size:12px;color:var(--muted)}
${WATERFALL_STYLE}${SITUATION_STYLE}${LINES_STYLE}`;

/** Renders the figures that differ, and names the others that are not 0 on one line. */
function renderFigures(compared) {
	const { differ = [], same = [] } = Object.groupBy(listFigures(compared), ({ differs }) =>
		differs ? 'differ' : 'same',
	);
	const tiles = differ.map(
		({ name, before, after }) =>
			`<li><small>${name}</small><span><span class="sr">before </span><s>${before}</s> → <span class="sr">after </span>${after}</span></li>`,
	);
	const kept = same
		.filter(({ after }) => !/^0\b/.test(after))
		.map(({ name, after }) => `${name.toLowerCase()} ${after}`)
		.join(', ');

	return `${tiles.length > 0 ? `<ul class="tiles">${tiles.join('')}</ul>` : ''}${kept ? `<p class="kept">No clear difference: ${kept}.</p>` : ''}`;
}

/** Lists every address once and in full, when one of them is written shorter than it is. */
function renderAddresses({ base, head }, nameOf) {
	const calls = [...base.calls, ...head.calls];
	const isShort = calls.some((call) => nameOf(call).includes('…'));
	const addresses = [...new Set(calls.map(({ method, path }) => `${method} ${path}`))];

	return isShort
		? `<details class="fold full"><summary>Show every address in full</summary><ul>${addresses.map((address) => `<li><code translate="no">${escapeHtml(address)}</code></li>`).join('')}</ul></details>`
		: '';
}

/** Shows what the calls send that send something else than before. */
function renderSent({ base, head }, nameOf) {
	const pairs = head.calls.flatMap((call, index) => {
		const { partner, sendsElse } = head.marks[index];

		return sendsElse ? [{ call, before: sentOf(base.calls[partner]), after: sentOf(call) }] : [];
	});
	const blocks = pairs
		.slice(0, MOST_SENT)
		.map(
			({ call, before, after }) =>
				`<p><code translate="no">${escapeHtml(`${call.method} ${nameOf(call)}`)}</code></p>${renderEdit(before, after)}${before === after ? `<p class="muted">It differs only in what is not shown: after the first ${MAX_SENT} characters, or in a private value.</p>` : ''}`,
		);
	const more =
		pairs.length > MOST_SENT ? `<p class="muted">And ${plural(pairs.length - MOST_SENT, 'more call')}.</p>` : '';

	return pairs.length > 0 ? `<div class="result"><h3>What is sent differs</h3>${blocks.join('')}${more}</div>` : '';
}

/** Says what a run came to beside its calls. */
function nameEnd({ exit, statuses, failed }) {
	if (failed) {
		return `The page could not do \`${failed.title}\``;
	}

	if (exit !== undefined) {
		return exit === null ? 'It did not end in 30 seconds' : `Exit code ${exit}`;
	}

	return `Status ${statuses.map((status) => status || 'none').join(', then ')}`;
}

/** Shows what came out for whoever caused the calls. */
function renderResult({ base, head, differences }) {
	const textOf = ({ outcome }) => `${nameEnd(outcome).replaceAll('`', '')}\n${outcome.text}`.trim();
	const isSame = !differences.includes('outcome') && textOf(base) === textOf(head);
	const { before, after } = cutOutputs(textOf(base), textOf(head));

	return isSame
		? `<details class="fold"><summary>What comes out is the same</summary>${renderEdit(after, after)}</details>`
		: `<div class="result"><h3>What comes out</h3>${renderEdit(before, after)}</div>`;
}

/** Renders one situation. */
function renderCase(run, item, hasNames) {
	const { base, head, control } = item;
	const nameOf = nameAddresses([...base.calls, ...head.calls]);
	const scale = {
		nameOf,
		...chooseScale(Math.max(...[base, head].flatMap(({ calls }) => calls.map(({ end }) => end)), 1)),
		names: hasNames,
	};
	const isMarked = [...base.marks, ...head.marks].some(({ change }) => change !== 'same');
	const signs = isMarked
		? '<p class="signs">− only before, + only after, ↕ at another place. A dotted line is a wait before a new attempt.</p>'
		: '';

	const calls = `${renderFigures(item)}<div class="falls">${renderWaterfall('base', base, scale)}${renderWaterfall('head', head, scale)}</div>${signs}${renderAddresses(item, nameOf)}${renderSent(item, nameOf)}${renderResult(item)}`;

	return `<section class="card case"><h2>${inlineCode(item.title)}</h2><p class="said"><strong>${escapeHtml(capitalize(describeCalls(item)))}.</strong>${control ? ` ${inlineCode(control)}` : ''}</p>${renderWay(item, run)}${control ? `<details><summary>Show the calls</summary><div class="fold">${calls}</div></details>` : calls}</section>`;
}

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Renders the comparison of network calls.
 *
 * @param {Record<string, any>} run The run, which holds the pull request.
 * @param {{ summary: string, files: { path: string, text: string }[], services: import('../../lib/runs/stand-in.mjs').Service[], cases: (import('../../lib/runs/run-case.mjs').Case & ReturnType<typeof import('../../lib/runs/compare-runs.mjs').compareRuns> & { control?: string })[] }} content
 *     What to say, the added files, the services, and each situation with what was recorded.
 * @returns {string} HTML.
 */
export function renderNetwork(run, { summary, files, services, cases }) {
	const sides = cases.flatMap(({ base, head }) => [base, head]);
	const names = new Set(sides.flatMap(({ calls }) => calls.map(({ service }) => service)));
	const blocked = [...new Set(sides.flatMap(({ outcome }) => outcome.blocked ?? []))];
	const first = cases.find(({ control }) => !control);
	const varying = cases.filter(({ base, head }) => base.varies || head.varies);

	return renderPage(run, {
		kind: 'Network calls',
		heading: `${first.title}: ${describeCalls(first).split('; ')[0]}`,
		summary,
		detail: `Recorded in ${plural(Math.min(...sides.map(({ runs }) => runs)), 'run')} of each commit. The run with the middle time is drawn.`,
		chips: names.size === 1 ? [`<span class="chip">To ${escapeHtml([...names][0])}</span>`] : [],
		style: STYLE,
		body: [
			...cases.map((item) => renderCase(run, item, names.size > 1)),
			renderServices(services, cases),
			renderAdded(files),
		].join('\n'),
		notes: [
			'The times come from this computer and from how long the made-up answers take. They compare the two commits, and do not say how fast a real service answers.',
			'Only calls over HTTP are recorded.',
			...varying.map(({ title }) => `In "${title}", not every run of a commit made the same calls.`),
			...(blocked.length > 0
				? [
						`The page also tried to reach ${blocked.map((host) => `\`${host}\``).join(', ')}, which was blocked.`,
					]
				: []),
		],
	});
}
