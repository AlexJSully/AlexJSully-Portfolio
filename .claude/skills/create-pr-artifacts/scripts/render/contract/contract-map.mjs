// Draws the list of a contract: what callers have in their code, what goes there instead, who it is about, and what they have
// to do. What comes out, the edit as code, and what happens without it stand behind one line of each row, which opens.
import { searchFor } from '../../lib/pull-request/find-callers.mjs';
import { renderChip } from '../colours/chip.mjs';
import { renderFold } from '../parts/section.mjs';
import { escapeHtml, handler, inlineCode, plural } from '../text/html.mjs';

/** How a caller who changes nothing notices it, the one that is easiest to miss first. */
export const NOTICES = {
	silent: { title: 'Stops working, no error', sign: '!', group: 'worse' },
	run: { title: 'Fails when it runs', sign: '×', group: 'worse' },
	build: { title: 'Build fails', sign: '×', group: 'worse' },
	result: { title: 'Same code, other result', sign: '≠', group: 'changed' },
};

/** What a change means for a caller, with how the heading of the page says it. */
export const IMPACTS = {
	breaking: { title: 'Breaking', sign: '!', group: 'worse', verdict: 'Breaking' },
	behaviour: { title: 'Other result', sign: '≠', group: 'changed', verdict: 'Not breaking' },
	improvement: { title: 'Improvement', sign: '✓', group: 'better', verdict: 'An improvement, not breaking' },
};

/** Style of the list. */
export const MAP_STYLE = `
.map{display:grid;gap:12px;margin-top:14px}
.map-use{border:1px solid var(--line);border-radius:8px;background:var(--inset)}
.map-use>h3{padding:8px 14px 0;color:var(--muted);font-size:13px}
.change{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;padding:10px 14px 12px}
.change+.change{border-top:1px solid var(--line)}
.edit{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;margin:0;font-size:14px;font-weight:400}
.edit .chip{margin-left:4px}
.edit .old,.edit .new{max-width:100%;padding:1px 8px;border:1px solid var(--edge);border-radius:6px;background:var(--card);overflow-wrap:anywhere}
.edit .gone{border-style:dashed;border-color:var(--removed)}
.edit .new{border-color:var(--new);background:var(--new-bg)}
.edit .none{color:var(--muted)}
.facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 14px;margin:0}
.facts dt{color:var(--muted);font-weight:600}
.facts dd{margin:0;overflow-wrap:anywhere}
.change .fold{margin-top:0}
.change .fold .fold{font-size:13px}
.change-body{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.change-body h5{margin:0 0 5px;font-size:13px}
.change-body .lines{background:var(--card)}
.reviewers>*+*{margin-top:9px}
.find-in{margin-top:14px}
.find-in h3{margin-bottom:2px}
.find-in textarea{display:block;width:100%;margin:6px 0;padding:7px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--inset);color:var(--fg);font:13px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;field-sizing:content;resize:vertical}
@media (max-width:760px){.facts{grid-template-columns:minmax(0,1fr);gap:0}.facts dd{margin-bottom:6px}.change-body .lines{grid-template-columns:minmax(0,1fr);white-space:pre-wrap;overflow-wrap:anywhere}}
`;

/**
 * Returns what a change means for a caller.
 *
 * @param {import('./contract.mjs').Entry} entry An entry that asks something of a caller.
 * @returns {keyof typeof IMPACTS} Its impact, which is breaking wherever code has to change.
 */
export const impactOf = ({ notice, impact }) => (notice === 'result' ? impact : 'breaking');

/**
 * Renders how a caller who changes nothing notices a change, as a sign and words. Where the changes of the page mean
 * different things for callers, it also says what this one means.
 *
 * @param {import('./contract.mjs').Entry} entry The entry.
 * @param {boolean} isMixed Whether they do.
 * @returns {string} HTML.
 */
export function renderImpact(entry, isMixed) {
	const impact = impactOf(entry);
	const tags = [
		...(isMixed ? [IMPACTS[impact]] : []),
		// The tag of a result that breaks nobody already says that only the result differs.
		...(isMixed && impact !== 'breaking' ? [] : [NOTICES[entry.notice]]),
	];

	return tags.map(({ group, title, sign }) => renderChip(group, title, sign)).join('');
}

/** Renders what a caller has in their code, and what goes in its place. */
function renderTarget({ notice, find, use }) {
	const old = (name) =>
		`<span class="sr">In your code today: </span><code class="${name}" translate="no">${escapeHtml(find)}</code>`;

	if (notice === 'result') {
		return `${old('old')}<span class="none">stays as it is</span>`;
	}

	return use
		? `${old('old')}<span aria-hidden="true">→</span><span class="sr"> becomes </span><code class="new" translate="no">${escapeHtml(use)}</code>`
		: `${old('old gone')}<span aria-hidden="true">→</span><span class="none">leave it out</span>`;
}

/**
 * Lists what becomes of the code of a caller, each change with who it is about and what they do.
 *
 * @param {[string, import('./contract.mjs').Entry[]][]} uses The entries that ask something of a caller, by what they belong
 *     to, in the order in which the page shows them.
 * @param {(entry: import('./contract.mjs').Entry, number: number) => string} renderBody Renders what a part of the row holds
 *     that can close, as HTML. It gets the number of the row, from 1.
 * @returns {string} HTML.
 */
export function renderMap(uses, renderBody) {
	const all = uses.flatMap(([, entries]) => entries);
	const isOpen = all.length === 1;
	const isMixed = new Set(all.map(impactOf)).size > 1;
	let number = 0;
	const frames = uses.map(([where, entries]) => {
		const rows = entries.map((entry) => {
			number += 1;

			const facts = [
				['Who is affected', entry.affects],
				['What to do', entry.action],
			].map(([term, text]) => `<dt>${term}</dt><dd>${inlineCode(text)}</dd>`);
			const body = `<div class="change-body"><p><strong>If you change nothing:</strong> ${inlineCode(entry.ifNothing)}</p>${renderBody(entry, number)}</div>`;
			const label = `Before and after<span class="sr"> of change ${number}</span>`;

			return `<article class="change"><h4 class="edit">${renderTarget(entry)}<span class="sr">. </span>${renderImpact(entry, isMixed)}</h4><dl class="facts">${facts.join('')}</dl>${renderFold(label, body, { isOpen })}</article>`;
		});

		return `<section class="map-use"><h3>${inlineCode(where)}</h3>${rows.join('')}</section>`;
	});

	return `<div class="map">${frames.join('')}</div>`;
}

/** Runs in the page when a reader goes to the command, by key or by pointer. */
function selectAll(event) {
	event.currentTarget.select();
}

/**
 * Renders the command that finds which entries touch the code of a caller.
 *
 * @param {import('./contract.mjs').Entry[]} entries The entries that ask something of a caller.
 * @returns {string} HTML.
 */
export function renderSearch(entries) {
	const { command, common } = searchFor(entries.map(({ find }) => find));
	const names = common.map((name) => `<code translate="no">${escapeHtml(name)}</code>`).join(', ');
	const heading = '<h3>Find these in your code</h3>';

	return command
		? `<div class="find-in">${heading}<p>Run this in your repository. The command is selected when you go to it.</p><textarea readonly rows="1" spellcheck="false" translate="no" aria-label="Command that finds these in your code" onfocus="${handler(selectAll)}" onclick="${handler(selectAll)}">${escapeHtml(command)}</textarea>${common.length > 0 ? `<p>Then look by hand for ${names}, which this command leaves out.</p>` : ''}</div>`
		: `<div class="find-in">${heading}<p>Look in your code by hand for ${names}.</p></div>`;
}

/** Returns the entries that ask for an edit, and those of which only the result differs. */
const splitAsking = (entries) => [
	entries.filter(({ notice }) => ['silent', 'run', 'build'].includes(notice)),
	entries.filter(({ notice }) => notice === 'result'),
];

/**
 * Says whether a contract breaks its callers, and how much they have to change.
 *
 * @param {import('./contract.mjs').Entry[]} entries The entries, of which at least one is not safe.
 * @returns {string} For example `Breaking: 7 edits in your code, 1 result differs`.
 */
export function describeVerdict(entries) {
	const [edits, results] = splitAsking(entries);
	const impacts = [...edits, ...results].map(impactOf);
	const { verdict } = IMPACTS[Object.keys(IMPACTS).find((name) => impacts.includes(name))];
	const counts = [
		...(edits.length > 0 ? [`${plural(edits.length, 'edit')} in your code`] : []),
		...(results.length > 0 ? [`${plural(results.length, 'result')} differ${results.length === 1 ? 's' : ''}`] : []),
		...(impacts.includes('breaking') ? [] : ['nothing to edit']),
	];

	return `${verdict}: ${counts.join(', ')}`;
}

/**
 * Says how many changes a caller has to find without help.
 *
 * @param {import('./contract.mjs').Entry[]} entries The entries.
 * @returns {string} A sentence, or nothing when each change that is missed stops the build or the program.
 */
export function describeSilence(entries) {
	const asking = splitAsking(entries).flat();
	const silent = asking.filter(({ notice }) => ['silent', 'result'].includes(notice)).length;

	if (silent === 0) {
		return '';
	}

	if (silent < asking.length) {
		return `No error tells you about ${silent} of these ${asking.length} changes.`;
	}

	return silent === 1 ? 'No error tells you about this change.' : 'No error tells you about any of these changes.';
}
