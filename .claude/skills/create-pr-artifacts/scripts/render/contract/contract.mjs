// Renders the contract: one row for each edit, from what callers have to what goes there instead, which opens to the edit as
// code and to the definitions that prove it.
import { renderChip } from '../colours/chip.mjs';
import { readBoth } from '../page/methods.mjs';
import { renderPage } from '../page/page.mjs';
import { renderFold, renderSection } from '../parts/section.mjs';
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
.links{font-size:13px}
.safe{display:grid;gap:8px;margin:10px 0 0;padding-left:20px}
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
	return file
		? renderLink(pr, fileUrl(pr.repo, pr.headSha, file), `From <code translate="no">${escapeHtml(file)}</code>`)
		: renderChip('made', 'Example');
}

/** Returns the language of the code of a caller: that of its file, or else that of what it calls. */
function callPlaces({ calls, before, after }) {
	const path = calls.file ?? (after ?? before)?.file;

	return path ? { before: { path }, after: { path } } : {};
}

/** Renders the links to the lines that define a thing on each commit, by the name of the side alone. */
function renderDefined(pr, { before, after }) {
	const link = (text, sha, { file, lines }) => renderLink(pr, fileUrl(pr.repo, sha, file, lines), text);

	return [
		before && link('Definition before', pr.baseSha, before),
		after && link('Definition after', pr.headSha, after),
	]
		.filter(Boolean)
		.join('');
}

/** Renders what proves an entry to a reviewer: what the thing is for, both signatures, and where its old name still is. */
function renderProof(pr, entry, number) {
	const { what, before, after, stillThere, stillWorks } = entry;
	const still = stillThere
		? `<p>The word also stands in <code translate="no">${escapeHtml(before.file)}</code> for something else: ${inlineCode(stillThere)}</p>`
		: '';
	const works = stillWorks
		? `<p class="links">${linkTo(pr, 'Old name still works', pr.headSha, stillWorks)}</p>`
		: '';

	return `<div class="reviewers"><p>${inlineCode(what)}</p>${renderEdit(before?.signature, after?.signature, { name: `Definition before and after, change ${number}`, before: before && { path: before.file }, after: after && { path: after.file } })}${works}${still}${renderLeft(pr, entry)}</div>`;
}

/** Renders what a row opens to: the edit in the code of a caller, what happens without it, and what proves it. */
function renderEntry(pr, entry, number) {
	const { notice, calls, ifNothing } = entry;
	const isResult = notice === 'result';

	return `${renderEdit(calls.before, isResult ? calls.before : calls.after, { name: isResult ? `Your code, which stays the same, change ${number}` : `Your code before and after, change ${number}`, ...callPlaces(entry) })}<p><strong>If you change nothing:</strong> ${inlineCode(ifNothing)}</p><p class="row links">${renderOrigin(pr, entry)}${renderDefined(pr, entry)}</p>${renderFold('More for reviewers', renderProof(pr, entry, number))}`;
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

/** Renders the answer to what a caller asks: what to change, and where. */
function renderAnswer(pr, entries) {
	const silence = describeSilence(entries);
	const uses = usesOf(entries);
	const list = renderMap(uses, (entry, number) => renderEntry(pr, entry, number));

	return renderSection(
		'What to change',
		`${silence ? `<p>${silence}</p>` : ''}${list}${renderSearch(uses.flatMap(([, members]) => members))}`,
		{ className: 'contract' },
	);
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
		style: LINES_STYLE + MAP_STYLE + STYLE,
		body: `${renderAnswer(pr, asking)}${nothing}`,
		notes: [
			'The AI model wrote this list from the code. It can miss a change, and nobody ran the code before and after.',
			...(asking.some(({ calls }) => !calls.file)
				? ['Code with the label Example was written for this page. It uses names of the definitions.']
				: []),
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
