// Renders the network calls of both commits: what differs in words and figures, then every call by its order. No time of an
// answer is shown, because stand-ins give them.
import { withoutBackticks } from '../../lib/core/text/code-span.mjs';
import { sentOf } from '../../lib/runs/compare-runs.mjs';
import { MAX_SENT } from '../../lib/runs/stand-in.mjs';
import { renderChip } from '../colours/chip.mjs';
import { renderPage } from '../page/page.mjs';
import { RECORDED } from '../page/sources.mjs';
import { compareStyle } from '../parts/compare.mjs';
import { renderFold, renderSection } from '../parts/section.mjs';
import {
	SITUATION_STYLE,
	countRuns,
	cutOutputs,
	makingOf,
	markSynthetic,
	renderAdded,
	renderServices,
	renderWay,
} from '../parts/situation.mjs';
import { escapeHtml, inlineCode, plural } from '../text/html.mjs';
import { LINES_STYLE, placeOfText, renderEdit } from '../text/marked-lines.mjs';
import { nameAddresses } from './address.mjs';
import { explainBehaviours } from './behaviour.mjs';
import { describeCalls, listFigures } from './say-calls.mjs';
import { WATERFALL_STYLE, renderWaterfalls } from './waterfall.mjs';

/** The most calls whose content is shown because it differs. */
const MOST_SENT = 4;

const STYLE = `${compareStyle()}
.said{margin:2px 0 0;font-size:15px}
.tiles{display:flex;flex-wrap:wrap;gap:8px 28px;margin:0 0 14px;padding:0;list-style:none}
.tiles small{display:block;color:var(--muted);font-size:13px}
.tiles span{font-size:19px;font-weight:600;font-variant-numeric:tabular-nums}
.tiles s{color:var(--muted);font-weight:400;text-decoration:none}
.result{margin-top:16px}
.result h3{margin-bottom:6px}
.signs{margin-top:10px;font-size:13px;color:var(--muted)}
.full li{margin:4px 0;overflow-wrap:anywhere}
.kept{margin:0 0 14px;font-size:13px;color:var(--muted)}
${WATERFALL_STYLE}${SITUATION_STYLE}${LINES_STYLE}`;

/** Says where the only time on the page comes from. */
const ABOUT_PAUSE =
	"The pause is how long the project's own code waited after a failure before it tried again, timed on this computer.";

/** Says in one line which figures, among those that are not 0, are the same, and which differ too little to tell. */
function renderKept(figures) {
	const shown = figures.filter(({ before, after }) => [before, after].some((text) => !['0', 'none'].includes(text)));
	const { same = [], close = [] } = Object.groupBy(shown, ({ said: [before, after] }) =>
		before === after ? 'same' : 'close',
	);
	const lines = [
		...(same.length > 0 ? [`The same before and after: ${same.map(({ said }) => said[1]).join(', ')}.`] : []),
		...(close.length > 0
			? [`No clear difference: ${close.map(({ said }) => `${said[0]} before and ${said[1]} after`).join(', ')}.`]
			: []),
	];

	return lines.map((line) => `<p class="kept">${line}</p>`).join('');
}

/** Renders the figures that differ, and names the others on one line. */
function renderFigures(compared, { differ, same }) {
	const tiles = differ.map(
		({ name, before, after }) =>
			`<li><small>${name}</small><span><span class="sr">before </span><s>${before}</s> → <span class="sr">after </span>${after}</span></li>`,
	);
	const hasPause = [compared.base, compared.head].some(({ figures }) => figures.waitedMs > 0);

	return `${tiles.length > 0 ? `<ul class="tiles">${tiles.join('')}</ul>` : ''}${hasPause ? `<p class="kept">${ABOUT_PAUSE}</p>` : ''}${renderKept(same)}`;
}

/** Lists every address once and in full, when one of them is written shorter than it is. */
function renderAddresses({ base, head }, nameOf) {
	const calls = [...base.calls, ...head.calls];
	const isShort = calls.some((call) => nameOf(call).includes('…'));
	const addresses = [...new Set(calls.map(({ method, path }) => `${method} ${path}`))];

	return isShort
		? renderFold(
				'Every address in full',
				`<ul>${addresses.map((address) => `<li><code translate="no">${escapeHtml(address)}</code></li>`).join('')}</ul>`,
				{ className: 'full' },
			)
		: '';
}

/** Says what the two texts of a call leave out, where that matters for reading them. */
function describeHidden(isSame, isCut) {
	if (isSame) {
		return `<p class="muted">It differs only in what is not shown: after the first ${MAX_SENT} characters, or in a private value.</p>`;
	}

	return isCut
		? `<p class="muted">Only the first ${MAX_SENT} characters are shown. A mark on the last line can come from that.</p>`
		: '';
}

/** Shows what the calls send that send something else than before. */
function renderSent({ base, head }, nameOf) {
	const pairs = head.calls.flatMap((call, index) => {
		const { partner, sendsElse } = head.marks[index];

		if (!sendsElse) {
			return [];
		}

		const earlier = base.calls[partner];
		const isCut = [earlier, call].some(({ sent }) => sent.length >= MAX_SENT);

		return [{ call, before: sentOf(earlier), after: sentOf(call), isCut }];
	});
	const blocks = pairs
		.slice(0, MOST_SENT)
		.map(
			({ call, before, after, isCut }) =>
				`<p><code translate="no">${escapeHtml(`${call.method} ${nameOf(call)}`)}</code></p>${renderEdit(before, after, { name: `Sent with ${call.method} ${nameOf(call)}, before and after`, before: placeOfText(before), after: placeOfText(after) })}${describeHidden(before === after, isCut)}`,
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

/** Shows what came out for whoever caused the calls, with a mark when that depends on something synthetic. */
function renderResult({ title, base, head, differences }, synthetic) {
	const textOf = ({ outcome }) => `${withoutBackticks(nameEnd(outcome))}\n${outcome.text}`.trim();
	const isSame = !differences.includes('outcome') && textOf(base) === textOf(head);
	const { before, after } = cutOutputs(textOf(base), textOf(head));
	const name = `What comes out, before and after: ${title}`;

	return isSame
		? renderFold('What comes out is the same', `${synthetic}${renderEdit(after, after, { name })}`)
		: `<div class="result"><h3>What comes out</h3>${synthetic}${renderEdit(before, after, { name })}</div>`;
}

/** Says how to read the drawing of the calls. */
function renderSigns({ base, head }) {
	const isMarked = [...base.marks, ...head.marks].some(({ change }) => change !== 'same');
	const hasPause = [...base.calls, ...head.calls].some(({ waitedMs }) => waitedMs > 0);
	const signs = [
		'Lengths show order, not time. Calls on the same step were open together.',
		...(isMarked ? ['− only before, + only after, ↕ at another place.'] : []),
		...(hasPause ? ['A dotted line is a pause before a retry.'] : []),
		...explainBehaviours([...base.calls, ...head.calls]),
	];

	return `<p class="signs">${signs.join(' ')}</p>`;
}

/** Renders one situation. */
function renderCase(run, item, { hasNames, given }, index) {
	const { base, head, control } = item;
	const nameOf = nameAddresses([...base.calls, ...head.calls]);
	const { differ = [], same = [] } = Object.groupBy(listFigures(item), ({ differs }) =>
		differs ? 'differ' : 'same',
	);
	// The figures that differ say what the sentence would.
	const said = [
		...(differ.length === 0 ? [`<strong>${escapeHtml(capitalize(describeCalls(item)))}.</strong>`] : []),
		...(control ? [inlineCode(control)] : []),
	];
	const calls = `${renderFigures(item, { differ, same })}${renderWaterfalls(`calls-${index}`, item, { hasNames, nameOf })}${renderSigns(item)}${renderAddresses(item, nameOf)}${renderSent(item, nameOf)}${renderResult(item, markSynthetic(given, item))}`;

	return renderSection(
		inlineCode(item.title),
		`${said.length > 0 ? `<p class="said">${said.join(' ')}</p>` : ''}${renderWay(item, run)}${control ? renderFold('The calls', calls, { isOpen: true }) : calls}`,
		{ id: index === 0 ? RECORDED : undefined },
	);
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
	const shown = { hasNames: names.size > 1, given: { services, files, scene: run.scene } };

	return renderPage(run, {
		kind: 'Network calls',
		heading: `${first.title}: ${describeCalls(first).split('; ')[0]}`,
		summary,
		detail: `Recorded in ${plural(Math.min(...sides.map(({ runs }) => runs)), 'run')} of each commit, of which one is drawn.`,
		chips: names.size === 1 ? [renderChip('fact', `To ${escapeHtml([...names][0])}`)] : [],
		style: STYLE,
		body: [
			renderServices(services, cases),
			...cases.map((item, index) => renderCase(run, item, shown, index)),
			renderAdded(files),
		].join('\n'),
		notes: [
			'How long the calls take is not here, and nothing on this page says whether the change is faster or slower.',
			...(services.some(({ kind }) => kind !== 'own')
				? ['A real service can answer more slowly, and then more calls can be open at the same time.']
				: []),
			'Only calls over HTTP are recorded.',
			...varying.map(({ title }) => `In "${title}", not every run of a commit made the same calls.`),
			...(blocked.length > 0
				? [
						`The page also tried to reach ${blocked.map((host) => `\`${host}\``).join(', ')}, which was blocked.`,
					]
				: []),
		],
		making: makingOf(
			run,
			{ services, files, cases },
			`Scripts played ${plural(cases.length, 'situation')} on both commits in turns, ${countRuns(sides)} on each, and recorded every call over HTTP.`,
		),
	});
}
