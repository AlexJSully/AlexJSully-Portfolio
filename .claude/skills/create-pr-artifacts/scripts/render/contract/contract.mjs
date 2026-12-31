// Renders the contract: whether it breaks callers, then each change with who it is about, what they do and what comes out
// before and after, and the definitions that prove it.
import { playsOf } from '../../lib/runs/caller-runs.mjs';
import { renderChip } from '../colours/chip.mjs';
import { readBoth } from '../page/methods.mjs';
import { renderPage } from '../page/page.mjs';
import { renderFold, renderSection } from '../parts/section.mjs';
import { SITUATION_STYLE, makingOf, renderAdded, renderServices } from '../parts/situation.mjs';
import { escapeHtml, fileUrl, inlineCode, plural } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';
import { LINES_STYLE, renderEdit } from '../text/marked-lines.mjs';
import {
	IMPACTS,
	MAP_STYLE,
	NOTICES,
	describeSilence,
	describeVerdict,
	impactOf,
	renderMap,
	renderSearch,
} from './contract-map.mjs';
import { OUTCOME_STYLE, renderOutcome } from './outcome.mjs';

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
 * @property {keyof typeof IMPACTS} [impact] What a result that differs means for a caller.
 * @property {string} [affects] Who the change is about.
 * @property {string} [action] What they do in their own project.
 * @property {Record<string, any>} [outcome] How the code of a caller is run, or why it is not.
 * @property {import('../../lib/builders/outcomes.mjs').Outcome | null} [recorded] What came out of it.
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

/** Renders what stands behind a row: what comes out, the edit in the code of a caller, and what proves it. */
function renderEntry(pr, entry, given, number) {
	const { notice, calls } = entry;
	const isResult = notice === 'result';
	const name = isResult
		? `Your code, which stays the same, change ${number}`
		: `Your code before and after, change ${number}`;

	return `${renderOutcome(pr, entry, given, number)}<div><h5>${isResult ? 'Your code, which stays the same' : 'The edit in your code'}</h5>${renderEdit(calls.before, isResult ? calls.before : calls.after, { name, ...callPlaces(entry) })}</div><p class="row links">${renderOrigin(pr, entry)}${renderDefined(pr, entry)}</p>${renderFold('More for reviewers', renderProof(pr, entry, number))}`;
}

/** Renders an entry that asks nothing of a caller, on one line. */
const renderSafe = (pr, entry) =>
	`<li><strong>${sayFate(entry)}.</strong> ${inlineCode(entry.what)} <span class="row links">${renderLinks(pr, entry)}</span></li>`;

/**
 * Groups the entries by what they belong to. What breaks is first, and of that the change that is easiest to miss, as it is
 * inside each group.
 */
function usesOf(entries) {
	const rank = (entry) => [Object.keys(IMPACTS).indexOf(impactOf(entry)), Object.keys(NOTICES).indexOf(entry.notice)];
	const sorted = entries.toSorted((one, other) => {
		const [[impact, notice], [otherImpact, otherNotice]] = [rank(one), rank(other)];

		return impact - otherImpact || notice - otherNotice;
	});

	return [...Map.groupBy(sorted, ({ where }) => where)];
}

/** Renders the answer to what a caller asks: whether it is about them, what to do, and what comes out. */
function renderAnswer(pr, entries, given) {
	const silence = describeSilence(entries);
	const uses = usesOf(entries);
	const list = renderMap(uses, (entry, number) => renderEntry(pr, entry, given, number));
	const differs = entries.filter(({ notice }) => notice === 'result').length;
	const edits = differs > 0 ? 'What to change, and what behaves differently' : 'What to change';

	return renderSection(
		differs === entries.length ? 'What behaves differently' : edits,
		`${silence ? `<p>${silence}</p>` : ''}${list}${renderSearch(uses.flatMap(([, members]) => members))}`,
		{ className: 'contract' },
	);
}

/** Returns what was run, each with a title for the commands that repeat it. */
const playedIn = (entries) =>
	entries
		.filter(({ recorded }) => recorded)
		.flatMap(({ find, outcome }) =>
			playsOf(outcome).map((item, index) => ({
				...item,
				title:
					index === 0
						? `Code with ${find}, unchanged, on both commits`
						: 'The same code after the edit, on the second commit',
			})),
		);

/** Says what this page does not show. */
function limitsOf(asking) {
	const isRecorded = asking.some(({ recorded }) => recorded);
	const isAll = asking.every(({ recorded }) => recorded);

	return [
		'The AI model wrote this list from the code, and it can miss a change.',
		...(isRecorded
			? ['What comes out was recorded for this input alone. Another input can give something else.']
			: []),
		...(isAll ? [] : [`Nobody ran the code before and after${isRecorded ? ' for every change' : ''}.`]),
		...(asking.some(({ calls }) => !calls.file)
			? ['Code with the label Example was written for this page. It uses names of the definitions.']
			: []),
	];
}

/** Says how the page was made. */
function makingFor(pr, entries, given) {
	const cases = playedIn(entries);
	const looked = [
		'Scripts looked up each name and signature in the lines of its commit.',
		...(entries.some(({ left }) => left)
			? ['Scripts searched the commit after the change for each name that is gone.']
			: []),
	];

	if (cases.length === 0) {
		return readBoth(pr, 'Nothing was run.', ...looked);
	}

	const recorded = entries.flatMap((entry) => entry.recorded ?? []);
	const edited = recorded.some((outcome) => outcome.edited)
		? ', and the edited code on the commit after the change,'
		: '';
	const making = makingOf(
		pr,
		{ ...given, cases },
		`Scripts ran the unchanged code of a caller on both commits${edited} ${recorded[0].runs} times each, and wrote down what came out.`,
	);

	return { ...making, ran: [...making.ran, ...looked] };
}

/**
 * Says what a contract asks of callers.
 *
 * @param {Entry[]} entries The entries.
 * @returns {string} For example `Breaking: 7 edits in your code, 1 result differs, 1 safe change`.
 */
export function describeContract(entries) {
	const safe = entries.filter(({ notice }) => notice === 'safe').length;

	return [describeVerdict(entries), ...(safe > 0 ? [plural(safe, 'safe change')] : [])].join(', ');
}

/**
 * Renders the contract.
 *
 * @param {import('../page/page.mjs').PullRequest} pr The pull request.
 * @param {{ summary: string, entries: Entry[], services?: import('../../lib/runs/stand-in.mjs').Service[], files?: { path: string, text: string }[] }} contract
 *     What changes for those who use the project, and what their code was given.
 * @returns {string} HTML.
 */
export function renderContract(pr, { summary, entries, services = [], files = [] }) {
	const given = { services, files };
	const cases = playedIn(entries);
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
		heading: describeVerdict(entries),
		summary,
		style: LINES_STYLE + SITUATION_STYLE + MAP_STYLE + OUTCOME_STYLE + STYLE,
		body: [
			renderAnswer(pr, asking, given),
			nothing,
			...(cases.length > 0 ? [renderServices(services, cases), renderAdded(files)] : []),
		].join(''),
		notes: limitsOf(asking),
		making: makingFor(pr, entries, given),
	});
}
