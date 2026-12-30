// Draws the list of a contract: what callers have in their code, what goes there instead, and how they notice a use that
// they miss. Each row opens to its edit.
import { searchFor } from '../../lib/pull-request/find-callers.mjs';
import { renderChip } from '../colours/chip.mjs';
import { renderFold } from '../parts/section.mjs';
import { escapeHtml, inlineCode, plural } from '../text/html.mjs';

/** How a caller who changes nothing notices it, the one that is easiest to miss first. */
export const NOTICES = {
	silent: { title: 'Stops working, no error', sign: '!', group: 'worse' },
	run: { title: 'Fails when it runs', sign: '×', group: 'worse' },
	build: { title: 'Build fails', sign: '×', group: 'worse' },
	result: { title: 'Same code, other result', sign: '≠', group: 'changed' },
};

/**
 * Style of the list. Every row divides the same width into the same shares, so that the names stand under each other.
 */
export const MAP_STYLE = `
.map{display:grid;gap:8px;margin-top:14px}
.map-heads,.change>summary{display:grid;grid-template-columns:14px minmax(0,5fr) 48px minmax(0,4fr) 200px;gap:0 8px;align-items:center}
.map-heads{padding:0 13px;color:var(--muted);font-size:13px;font-weight:600}
.map-heads :first-child{grid-column:2}
.map-heads :nth-child(2){grid-column:4}
.map-use{padding:7px 0 5px;border:1px solid var(--line);border-radius:8px;background:var(--inset)}
.map-use h3{padding:0 12px 2px;font-size:13px}
.change>summary{width:auto;padding:4px 12px;font-weight:400}
.change>summary:hover,.change>summary:active{background:var(--accent-bg)}
.change>summary:focus-visible{outline-offset:-2px}
.change-body{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;padding:8px 12px 14px 34px}
.change-body .lines{background:var(--card)}
.change-body .fold{margin-top:0;font-size:13px}
.reviewers>*+*{margin-top:9px}
.map .old,.map .new{justify-self:start;max-width:100%;padding:1px 8px;border:1px solid var(--line);border-radius:6px;background:var(--card);overflow-wrap:anywhere}
.map .old{border-style:dashed;border-color:var(--muted)}
.map .new{border-color:var(--new);background:var(--new-bg)}
.map .none{color:var(--muted)}
.wire{position:relative;height:2px;background:var(--muted)}
.wire::after{position:absolute;right:-1px;top:50%;width:7px;height:7px;border:solid var(--muted);border-width:2px 2px 0 0;transform:translateY(-50%) rotate(45deg);content:''}
.wire--none::after,.wire--result::after{right:50%;width:auto;height:auto;padding:0 4px;border:0;background:var(--inset);color:var(--muted);font:700 15px/1 system-ui,sans-serif;transform:translate(50%,-50%);content:'×'}
.wire--result::after{content:'≠'}
.map summary .chip{justify-self:start}
.search{font-size:13px}
.search p{margin:4px 0}
.search code{display:block;user-select:all;padding:7px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--inset);cursor:pointer}
.search .common{display:inline;user-select:auto;padding:0;border:0;background:none;cursor:auto}
@media (max-width:760px){.map-heads{display:none}.change>summary{grid-template-columns:14px 28px minmax(0,1fr);row-gap:5px;padding-block:7px}.map .old,.map summary .chip{grid-column:2/-1}.change .wire{grid-column:2}.change+.change{border-top:1px solid var(--line)}.change-body{padding-left:12px}}
`;

/**
 * Renders how a caller notices a change, as a sign and words.
 *
 * @param {keyof typeof NOTICES} notice The notice.
 * @returns {string} HTML.
 */
export function renderNotice(notice) {
	const { title, sign, group } = NOTICES[notice];

	return renderChip(group, title, sign);
}

/** Renders what goes in the place of the old code, with the wire that leads there. */
function renderTarget({ notice, use }) {
	if (notice === 'result') {
		return '<span class="wire wire--result"></span><span class="none">gives another result</span>';
	}

	return use
		? `<span class="wire"></span><span class="sr"> becomes </span><code class="new" translate="no">${escapeHtml(use)}</code>`
		: '<span class="wire wire--none"></span><span class="none">leave it out</span>';
}

/**
 * Lists what becomes of the code of a caller, one row for each change, which opens to what there is to say about it.
 *
 * @param {[string, import('./contract.mjs').Entry[]][]} uses The entries that ask something of a caller, by what they belong
 *     to, in the order in which the page shows them.
 * @param {(entry: import('./contract.mjs').Entry, number: number) => string} renderBody Renders what a row opens to, as
 *     HTML. It gets the number of the row, from 1.
 * @returns {string} HTML.
 */
export function renderMap(uses, renderBody) {
	let number = 0;
	const frames = uses.map(([where, entries]) => {
		const rows = entries.map((entry) => {
			number += 1;

			return `<details class="change"><summary><code class="old" translate="no">${escapeHtml(entry.find)}</code>${renderTarget(entry)}<span class="sr">. </span>${renderNotice(entry.notice)}</summary><div class="change-body">${renderBody(entry, number)}</div></details>`;
		});

		return `<section class="map-use"><h3>${inlineCode(where)}</h3>${rows.join('')}</section>`;
	});

	return `<div class="map"><div class="map-heads" aria-hidden="true"><span>In your code today</span><span>From this version</span><span>If you change nothing</span></div>${frames.join('')}</div>`;
}

/**
 * Renders the command that finds which entries touch the code of a caller.
 *
 * @param {import('./contract.mjs').Entry[]} entries The entries that ask something of a caller.
 * @returns {string} HTML.
 */
export function renderSearch(entries) {
	const { command, common } = searchFor(entries.map(({ find }) => find));
	const names = common.map((name) => `<code class="common" translate="no">${escapeHtml(name)}</code>`).join(', ');

	return command
		? renderFold(
				'Find these in your code',
				`<p>Click the command to select it, and run it in your repository:</p><code translate="no">${escapeHtml(command)}</code>${common.length > 0 ? `<p>Then look by hand for ${names}, which this command leaves out.</p>` : ''}`,
				{ className: 'search' },
			)
		: `<div class="search"><p>Look in your code by hand for ${names}.</p></div>`;
}

/** Returns the entries that ask for an edit, and those of which only the result differs. */
const splitAsking = (entries) => [
	entries.filter(({ notice }) => ['silent', 'run', 'build'].includes(notice)),
	entries.filter(({ notice }) => notice === 'result'),
];

/** Counts the results that differ. */
const countResults = ({ length }) => `${plural(length, 'result')} that differ${length === 1 ? 's' : ''}`;

/**
 * Says how much a caller has to change.
 *
 * @param {import('./contract.mjs').Entry[]} entries The entries.
 * @returns {string} For example `7 edits to look for in your code, 1 result that differs`.
 */
export function describeWork(entries) {
	const [edits, results] = splitAsking(entries);

	return [
		edits.length > 0 ? `${plural(edits.length, 'edit')} to look for in your code` : 'No edits in your code',
		...(results.length > 0 ? [countResults(results)] : []),
	].join(', ');
}

/**
 * Says how many edits a caller has to find without help.
 *
 * @param {import('./contract.mjs').Entry[]} entries The entries.
 * @returns {string} A sentence, or nothing when each edit that is missed stops the build or the program.
 */
export function describeSilence(entries) {
	const [edits] = splitAsking(entries);
	const silent = edits.filter(({ notice }) => notice === 'silent').length;

	if (silent === 0) {
		return '';
	}

	if (silent < edits.length) {
		return `${silent} of these ${edits.length} edits ${silent === 1 ? 'shows no error when you miss it' : 'show no error when you miss them'}.`;
	}

	return silent === 1 ? 'No error tells you when you miss it.' : 'No error tells you when you miss any of them.';
}
