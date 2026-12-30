// Renders the contract: a map from what callers have to what goes there instead, then each edit as code, and behind a
// switch the definitions that prove it.
import { renderChip } from '../colours/chip.mjs';
import { readBoth } from '../page/methods.mjs';
import { renderPage } from '../page/page.mjs';
import { CHOICES_STYLE, renderChoices } from '../parts/compare.mjs';
import { renderFold, renderSection } from '../parts/section.mjs';
import { BAR_HEIGHT, VIEWER_STYLE, renderViewer } from '../parts/viewer.mjs';
import { escapeHtml, fileUrl, inlineCode, plural } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';
import { LINES_STYLE, renderEdit } from '../text/marked-lines.mjs';
import {
	MAP_STYLE,
	NOTICES,
	describeSilence,
	describeWork,
	renderMap,
	renderNotice,
	renderSearch,
} from './contract-map.mjs';

/** The most places that are named where the repository still has an old name. */
const MOST_LEFT = 5;

const STYLE = `
.contract h2{font-size:19px}
.use{margin:0}
.use+.use{margin-top:18px}
.use h3{font-size:16px;color:var(--muted)}
.edit{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;padding:14px 0 18px;scroll-margin-top:${BAR_HEIGHT}px}
.edit+.edit{border-top:1px solid var(--line)}
.edit:focus{outline:none}
.edit:focus-visible{outline:2px solid var(--accent);outline-offset:4px;border-radius:4px}
.edit h4{margin:0;font-size:17px;line-height:1.35}
.own,.proof{display:grid;grid-template-columns:minmax(0,1fr);gap:9px}
.links{font-size:13px}
.safe{display:grid;gap:8px;margin:10px 0 0;padding-left:20px}
.to-map{padding:4px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--card);color:var(--fg);font:600 13px/1.5 system-ui,sans-serif;cursor:pointer}
.to-map:hover{border-color:var(--accent);background:var(--accent-bg)}
.to-map:active{background:var(--accent-bg)}
.to-map .arrow{display:none}
@media (max-width:600px){.to-map .wide{display:none}.to-map .arrow{display:inline}}
.viewer:has([name=view][value=code]:checked) .proof,.viewer:has([name=view][value=definitions]:checked) .own{display:none}
@media print{.contract .proof,.contract .own{display:grid!important}}
`;

/**
 * One place that defines something, on one commit.
 *
 * @typedef {{ name: string, signature: string, file: string, lines: [number, number] }} Definition
 */

/**
 * One thing that others use, and what the pull request does to it.
 *
 * @typedef {object} Entry
 * @property {keyof typeof NOTICES | 'safe'} notice How a caller who changes nothing notices it.
 * @property {string} where What it belongs to, which entries share as their heading.
 * @property {string} what What it was or is for.
 * @property {string} [find] What a caller has in their code.
 * @property {string} [use] What goes there instead. An edit without it leaves `find` out.
 * @property {string} [action] What a caller has to do.
 * @property {{ before?: string, after?: string, file?: string }} [calls] The code of a caller before and after, and the file
 *     that both are from. Without one, the code is an example. A call whose result alone differs has no `after`.
 * @property {string} [ifNothing] What happens to code that stays as it is.
 * @property {Definition} [before] Where base defines it. A new one has none.
 * @property {Definition} [after] Where head defines it. A removed one has none.
 * @property {string} [stillThere] What else has the old name in the same file.
 * @property {{ file: string, lines: [number, number] }} [stillWorks] Where head still takes the old name.
 * @property {{ path: string, line: number }[]} [left] Where head still has the old name. It is empty only when all of head was searched.
 */

/** Says in a sentence what happened to a thing that asks nothing of a caller, as HTML. */
function sayFate({ before, after }) {
	const code = ({ name }) => `<code translate="no">${escapeHtml(name)}</code>`;

	if (!after) {
		return `${code(before)} is gone, and still works`;
	}

	if (!before) {
		return `${code(after)} is new`;
	}

	return before.name === after.name
		? `${code(after)} has changed`
		: `${code(before)} is now called ${code(after)}, and the old name still works`;
}

/** Renders a link to lines of a file on one commit. */
const linkTo = (pr, text, sha, { file, lines }) =>
	renderLink(
		pr,
		fileUrl(pr.repo, sha, file, lines),
		`${text}: <code translate="no">${escapeHtml(`${file}:${lines[0]}`)}</code>`,
	);

/** Renders the links to the lines that define a thing on each commit. */
function renderLinks(pr, { before, after, stillWorks }) {
	return [
		before && linkTo(pr, 'Before', pr.baseSha, before),
		after && linkTo(pr, 'After', pr.headSha, after),
		stillWorks && linkTo(pr, 'Old name still works', pr.headSha, stillWorks),
	]
		.filter(Boolean)
		.join('');
}

/** Says where the repository still has the old name, or that it has it nowhere. */
function renderLeft(pr, { left }) {
	if (!left) {
		return '';
	}

	const places = left
		.slice(0, MOST_LEFT)
		.map(({ path, line }) =>
			renderLink(
				pr,
				fileUrl(pr.repo, pr.headSha, path, [line, line]),
				`<code translate="no">${escapeHtml(`${path}:${line}`)}</code>`,
			),
		);
	const more = left.length > MOST_LEFT ? `, and ${plural(left.length - MOST_LEFT, 'more file')}` : '';

	return left.length > 0
		? `<p><strong>Check whether each belongs there:</strong> the old name is still in ${places.join(', ')}${more}.</p>`
		: '<p>The old name is nowhere else in this repository. Not searched: changelogs, generated files, and folders with built, installed or hidden files other than <code translate="no">.github</code>.</p>';
}

/** Says where the code of a caller is from, or that it is an example. */
function renderOrigin(pr, { calls: { file } }) {
	if (file) {
		return `<p class="links">This code is from ${renderLink(pr, fileUrl(pr.repo, pr.headSha, file), `<code translate="no">${escapeHtml(file)}</code>`)}</p>`;
	}

	return `<p class="synthetic">${renderChip('made', 'Example')} <span>This code of a caller was written for this page. It uses names of the definitions below.</span></p>`;
}

/** Returns the language of the code of a caller: that of its file, or else that of what it calls. */
function callPlaces({ calls, before, after }) {
	const path = calls.file ?? (after ?? before)?.file;

	return path ? { before: { path }, after: { path } } : {};
}

/** Renders one entry that asks something of a caller: the edit in their code, or the definitions behind it. */
function renderEntry(pr, entry, number) {
	const { notice, action, calls, ifNothing, what, before, after, stillThere } = entry;
	const still = stillThere
		? `<p>The word also stands in <code translate="no">${escapeHtml(before.file)}</code> for something else: ${inlineCode(stillThere)}</p>`
		: '';

	return `<article class="edit" id="edit-${number}" tabindex="-1"><div class="row"><h4>${inlineCode(action)}</h4>${renderNotice(notice)}</div>
<div class="own">${renderOrigin(pr, entry)}${renderEdit(calls.before, notice === 'result' ? calls.before : calls.after, { name: notice === 'result' ? `Your code, which stays the same, change ${number}` : `Your code before and after, change ${number}`, ...callPlaces(entry) })}<p><strong>If you change nothing:</strong> ${inlineCode(ifNothing)}</p>${after ? `<p class="links">${linkTo(pr, 'New definition', pr.headSha, after)}</p>` : ''}</div>
<div class="proof"><p>${inlineCode(what)}</p>${renderEdit(before?.signature, after?.signature, { name: `Definition before and after, change ${number}`, before: before && { path: before.file }, after: after && { path: after.file } })}<p class="row links">${renderLinks(pr, entry)}</p>${still}${renderLeft(pr, entry)}</div></article>`;
}

/** Renders an entry that asks nothing of a caller, on one line. */
const renderSafe = (pr, entry) =>
	`<li><strong>${sayFate(entry)}.</strong> ${inlineCode(entry.what)} <span class="row links">${renderLinks(pr, entry)}</span></li>`;

/** Groups the entries by what they belong to. The group with the change that is easiest to miss is first, as it is inside each. */
function usesOf(entries) {
	const rank = ({ notice }) => Object.keys(NOTICES).indexOf(notice);
	const sorted = entries.toSorted((one, other) => rank(one) - rank(other));

	return [...Map.groupBy(sorted, ({ where }) => where)];
}

/** Renders the answer to what a caller asks first: what to change, and where. */
function renderAnswer(entries, uses) {
	const silence = describeSilence(entries);

	return renderSection(
		'What to change',
		`${silence ? `<p>${silence}</p>` : ''}${renderMap(uses)}${renderSearch(uses.flatMap(([, members]) => members))}`,
		{ id: 'map', className: 'contract' },
	);
}

/** Renders each edit under what it belongs to, with a switch that turns all of them to their definitions. */
function renderEdits(pr, uses) {
	let number = 0;
	const sections = uses.map(([where, entries]) => {
		const edits = entries.map((entry) => {
			number += 1;

			return renderEntry(pr, entry, number);
		});

		return renderFold(`<h3>${inlineCode(where)}</h3>`, edits.join(''), { isOpen: true, className: 'use' });
	});
	const tools = `${renderChoices('view', 'What to show for each change', { code: 'Your code', definitions: 'Definitions, for reviewers' })}<button class="to-map end" type="button" aria-label="Back to all changes" data-go="map"><span class="wide">Back to all changes</span><span class="arrow">↑</span></button>`;

	return renderSection('Each change', renderViewer(tools, sections.join('')), { className: 'contract' });
}

/**
 * Says what a contract asks of callers.
 *
 * @param {Entry[]} entries The entries.
 * @returns {string} For example `7 edits to look for in your code, 1 result that differs, 1 safe change`.
 */
export function describeContract(entries) {
	const safe = entries.filter(({ notice }) => notice === 'safe').length;

	return [describeWork(entries), ...(safe > 0 ? [plural(safe, 'safe change')] : [])].join(', ');
}

/**
 * Renders the contract.
 *
 * @param {import('../page/page.mjs').PullRequest} pr The pull request.
 * @param {{ summary: string, entries: Entry[] }} contract What changes for those who use the project.
 * @returns {string} HTML.
 */
export function renderContract(pr, { summary, entries }) {
	const [safe, asking] = [true, false].map((isSafe) =>
		entries.filter(({ notice }) => (notice === 'safe') === isSafe),
	);
	const uses = usesOf(asking);
	const nothing =
		safe.length > 0
			? renderSection(
					`Nothing to do for ${safe.length === 1 ? 'this' : 'these'}`,
					`<ul class="safe">${safe.map((entry) => renderSafe(pr, entry)).join('')}</ul>`,
					{ className: 'contract' },
				)
			: '';

	return renderPage(pr, {
		kind: 'Contract',
		heading: describeWork(entries),
		summary,
		style: VIEWER_STYLE + CHOICES_STYLE + LINES_STYLE + MAP_STYLE + STYLE,
		body: `${uses.length > 0 ? renderAnswer(entries, uses) + renderEdits(pr, uses) : ''}${nothing}`,
		notes: [
			'The AI model wrote this list from the code. It can miss a change, and nobody ran the code before and after.',
		],
		making: {
			...readBoth(
				pr,
				'Nothing was run. Scripts looked up each name and signature in the lines of its commit.',
				...(entries.some(({ left }) => left)
					? ['Scripts searched the commit after the change for each name that is gone.']
					: []),
			),
		},
	});
}
