// Draws the map of a contract: what callers have in their code, what goes there instead, and how they notice a use that
// they miss. Each row leads to its edit.
import { searchFor } from '../lib/pull-request/find-callers.mjs';
import { LEAST_TOUCH, escapeHtml, inlineCode, plural } from './html.mjs';

/** How a caller who changes nothing notices it, the one that is easiest to miss first. */
export const NOTICES = {
	silent: { title: 'Stops working, no error', sign: '!', tone: ' chip--red' },
	run: { title: 'Fails when it runs', sign: '×', tone: '' },
	build: { title: 'Build fails', sign: '×', tone: '' },
	result: { title: 'Same code, other result', sign: '≠', tone: '' },
};

/** Style of the map. Its rows share the columns of the whole map, so that the names stand under each other. */
export const MAP_STYLE = `
.map{display:grid;grid-template-columns:fit-content(38%) minmax(44px,90px) fit-content(38%) minmax(max-content,1fr);row-gap:8px;margin-top:14px}
.map-heads,.map-use,.map-use ul,.map-use li,.map-use button{display:grid;grid-column:1/-1;grid-template-columns:subgrid}
.map-heads{padding:0 13px;color:var(--muted);font-size:12px;font-weight:600}
.map-heads :nth-child(2){grid-column:3}
.map-use{padding:7px 0 5px;border:1px solid var(--line);border-radius:8px;background:var(--inset)}
.map-use h3{grid-column:1/-1;padding:0 12px 2px;font-size:13px}
.map-use ul{padding:0;list-style:none}
.map-use button{align-items:center;padding:4px 12px;border:0;border-radius:6px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.map-use button:hover{background:var(--accent-bg)}
.map-use button:focus-visible{outline-offset:-2px}
.map .old,.map .new{justify-self:start;padding:1px 8px;border:1px solid var(--line);border-radius:6px;background:var(--card)}
.map .old{border-style:dashed;border-color:var(--muted)}
.map .new{border-color:var(--green);background:var(--green-bg)}
.map .none{color:var(--muted)}
.wire{position:relative;height:2px;margin:0 8px;background:var(--muted)}
.wire::after{position:absolute;right:-1px;top:50%;width:7px;height:7px;border:solid var(--muted);border-width:2px 2px 0 0;transform:translateY(-50%) rotate(45deg);content:''}
.wire--none::after,.wire--result::after{right:50%;width:auto;height:auto;padding:0 4px;border:0;background:var(--inset);color:var(--muted);font:700 15px/1 system-ui,sans-serif;transform:translate(50%,-50%);content:'×'}
.wire--result::after{content:'≠'}
.map .chip{justify-self:start;margin-left:14px}
.sign{font-weight:800}
.search{margin-top:14px;font-size:13px}
.search p{margin:4px 0}
.search code{display:block;user-select:all;padding:7px 10px;border:1px solid var(--line);border-radius:6px;background:var(--inset);cursor:pointer}
.search .common{display:inline;user-select:auto;padding:0;border:0;background:none;cursor:auto}
@media (max-width:700px){.wire{margin:0 5px}.map{grid-template-columns:fit-content(55%) 32px minmax(0,1fr)}.map-heads{display:none}.map .chip{grid-column:1/-1;margin:5px 0 3px}.map-use li+li{border-top:1px solid var(--line)}}
@media (pointer:coarse){.map-use button{min-height:${LEAST_TOUCH}px}}
`;

/**
 * Renders how a caller notices a change, as a sign and words.
 *
 * @param {keyof typeof NOTICES} notice The notice.
 * @returns {string} HTML.
 */
export function renderNotice(notice) {
	const { title, sign, tone } = NOTICES[notice];

	return `<span class="chip${tone}"><span class="sign" aria-hidden="true">${sign}</span>${title}</span>`;
}

/** Goes to an edit, whose place holds whether the page shows edits or definitions. */
const goTo = (number) =>
	escapeHtml(
		`var e=document.getElementById('edit-${number}');e.scrollIntoView({block:'start'});e.focus({preventScroll:true})`,
	);

/** Renders what goes in the place of the old code, with the wire that leads there. */
function renderTarget({ notice, use }) {
	if (notice === 'result') {
		return '<span class="wire wire--result"></span><span class="none">gives another result</span>';
	}

	return use
		? `<span class="wire"></span><span class="sr"> becomes </span><code class="new">${escapeHtml(use)}</code>`
		: '<span class="wire wire--none"></span><span class="none">leave it out</span>';
}

/**
 * Draws what becomes of the code of a caller.
 *
 * @param {[string, import('./contract.mjs').Entry[]][]} uses The entries that ask something of a caller, by what they belong
 *     to, in the order in which the page shows them.
 * @returns {string} HTML.
 */
export function renderMap(uses) {
	let number = 0;
	const frames = uses.map(([where, entries]) => {
		const rows = entries.map((entry) => {
			number += 1;

			return `<li><button type="button" onclick="${goTo(number)}"><code class="old">${escapeHtml(entry.find)}</code>${renderTarget(entry)}<span class="sr">. </span>${renderNotice(entry.notice)}</button></li>`;
		});

		return `<section class="map-use"><h3>${inlineCode(where)}</h3><ul>${rows.join('')}</ul></section>`;
	});

	return `<div class="map" translate="no"><div class="map-heads" aria-hidden="true"><span>In your code today</span><span>From this version</span><span style="padding-left:14px">If you change nothing</span></div>${frames.join('')}</div>`;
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
		? `<details class="search"><summary>Find which of these your code uses, with one command</summary><p>Click the command to select it, and run it in your repository:</p><code translate="no">${escapeHtml(command)}</code>${common.length > 0 ? `<p>Then look by hand for ${names}, which this command leaves out.</p>` : ''}</details>`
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

	if (edits.length + results.length === 0) {
		return 'Nothing to change in your code';
	}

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
