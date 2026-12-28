// Renders the contract: who has to change something and what, then each change in the words of its users, and only then
// the definitions that prove it.
import { CHOICES_STYLE, renderChoices } from './compare.mjs';
import { escapeHtml, fileUrl, inlineCode, renderPage } from './page.mjs';
import { BAR_HEIGHT, VIEWER_STYLE, renderViewer } from './viewer.mjs';

/** What each effect is called: beside an entry, in a count of one, and in a count of several. */
const EFFECTS = {
	breaks: { title: 'Breaks callers', one: 'breaks callers', many: 'break callers', tone: 'red' },
	differs: { title: 'Behaves differently', one: 'behaves differently', many: 'behave differently', tone: 'amber' },
	safe: { title: 'Safe', one: 'is safe', many: 'are safe', tone: 'green' },
};

/** The effects that ask something of a caller. */
const ASKS = ['breaks', 'differs'];

const STYLE = `
.contract h2{font-size:18px;text-wrap:balance}
.act{border-collapse:separate;border-spacing:0}
.act th,.act td{width:50%;padding:9px 12px 9px 0}
.act thead th{border-bottom:1px solid var(--muted);color:var(--fg);font-size:13px}
.act button{display:block;width:100%;padding:0;border:0;background:none;color:var(--accent);font:inherit;text-align:left;text-decoration:underline;text-underline-offset:.2em;cursor:pointer}
.act button:hover{text-decoration-thickness:2px}
.act+h3{margin:22px 0 4px}
.area+.area{margin-top:30px}
.area h2{margin:0}
.entry{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:18px 0;scroll-margin-top:${BAR_HEIGHT}px}
.entry+.entry{border-top:1px solid var(--line)}
.entry:focus{outline:none}
.entry:focus-visible{outline:2px solid var(--accent);outline-offset:4px;border-radius:4px}
.entry h3{font-size:16px;line-height:1.35}
.entry p,.entry dd{max-width:72ch}
.entry dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 16px;margin:0}
.entry dt{font-weight:600}
.entry dd{margin:0}
.entry .do{font-weight:600}
.signature,.calls pre{margin:0;padding:7px 10px;border:1px solid var(--line);border-radius:6px;background:var(--inset);white-space:pre-wrap;overflow-wrap:anywhere;font-size:12.5px;line-height:1.55}
.signature{padding:0;overflow:hidden}
.signature div{padding:5px 10px 5px 26px;text-indent:-16px}
.signature div::before{content:attr(data-sign);display:inline-block;width:16px;text-indent:0;font-weight:700}
.signature .was{background:var(--red-bg)}.signature .now{background:var(--green-bg)}
.signature .was::before{color:var(--red)}.signature .now::before{color:var(--green)}
.contract mark{border-radius:3px;color:inherit;font-weight:700;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px;background:none}
.was mark{text-decoration-color:var(--red)}.now mark{text-decoration-color:var(--green)}
.calls{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:10px}
.calls figcaption{margin-bottom:4px;font-size:12px;font-weight:600;color:var(--muted)}
.entry details{font-size:13px}
.entry summary{color:var(--muted)}
.entry details>*+*{margin-top:8px}
.safe{display:grid;gap:8px;margin:10px 0 0;padding-left:20px}
@media (max-width:600px){.act,.act tbody,.act tr,.act td{display:block;width:100%}.act thead{display:none}.act tr{padding:10px 0;border-bottom:1px solid var(--line)}.act td{padding:0;border:0}.act td:first-child::before{content:'If you '}.act td:last-child{margin-top:4px}.act td:last-child::before{content:'Do this: ';font-weight:600}.act button{display:inline}.entry dl{grid-template-columns:minmax(0,1fr);gap:2px}.entry dd+dt{margin-top:8px}}
${Object.keys(EFFECTS)
	.map((effect) => {
		const chosen = `.viewer:has([name=effect][value=${effect}]:checked)`;

		return `${chosen} .entry:not(.entry--${effect}),${chosen} .area:not(:has(.entry--${effect})){display:none}`;
	})
	.join('\n')}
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
 * @property {keyof typeof EFFECTS} effect What it means for a caller.
 * @property {string} where What callers use it with, which entries share as their heading.
 * @property {string} what What it is for.
 * @property {string} [ifYou] Who it affects, as the rest of a sentence that starts with "If you".
 * @property {string} [ifNothing] What happens to code that stays as it is.
 * @property {string} [action] What a caller has to do.
 * @property {Definition} [before] Where base defines it. A new one has none.
 * @property {Definition} [after] Where head defines it. A removed one has none.
 * @property {{ before?: string, after?: string }} [calls] The same call before and after.
 * @property {string} [stillThere] What else has the old name in the same file.
 * @property {{ file: string, lines: [number, number] }} [stillWorks] Where head still takes the old name.
 */

/** Splits a signature into words, signs, and the space between them. */
const wordsOf = (text) => text.match(/\w+|\s+|[^\w\s]/g) ?? [];

/**
 * Finds the words of two signatures that differ.
 *
 * @param {string} before The signature on base.
 * @param {string} after The signature on head.
 * @returns {{ before: { text: string, isChanged: boolean }[], after: { text: string, isChanged: boolean }[] }} Both in parts.
 */
export function compareSignatures(before, after) {
	const [left, right] = [wordsOf(before), wordsOf(after)];
	// Each cell holds how many words the rest of both have in common.
	const common = Array.from({ length: left.length + 1 }, () => Array(right.length + 1).fill(0));

	for (let row = left.length - 1; row >= 0; row--) {
		for (let column = right.length - 1; column >= 0; column--) {
			common[row][column] =
				left[row] === right[column]
					? common[row + 1][column + 1] + 1
					: Math.max(common[row + 1][column], common[row][column + 1]);
		}
	}

	const parts = { before: [], after: [] };
	const add = (side, text, isChanged) => {
		const last = parts[side].at(-1);

		if (last?.isChanged === isChanged) {
			last.text += text;
		} else {
			parts[side].push({ text, isChanged });
		}
	};
	let [row, column] = [0, 0];

	while (row < left.length || column < right.length) {
		if (row < left.length && column < right.length && left[row] === right[column]) {
			add('before', left[row++], false);
			add('after', right[column++], false);
		} else if (
			column === right.length ||
			(row < left.length && common[row + 1][column] >= common[row][column + 1])
		) {
			add('before', left[row++], true);
		} else {
			add('after', right[column++], true);
		}
	}

	return parts;
}

/** Renders text in parts, with what differs marked. */
const renderParts = (parts) =>
	parts
		.map(({ text, isChanged }) =>
			isChanged && text.trim() ? `<mark>${escapeHtml(text)}</mark>` : escapeHtml(text),
		)
		.join('');

/** Returns two texts in parts. When there is only one, nothing in it is marked. */
function partsOf(before, after) {
	const plain = (text) => text && [{ text, isChanged: false }];

	return before && after ? compareSignatures(before, after) : { before: plain(before), after: plain(after) };
}

/** Renders the signature on both commits, with what differs marked. One that stays the same stands once. */
function renderSignature({ before, after }) {
	const parts = partsOf(before?.signature, after?.signature);
	const line = (side, sign, name) =>
		parts[side]
			? `<div class="${name}" data-sign="${sign}"><span class="sr">${side === 'before' ? 'Before' : 'After'}: </span>${renderParts(parts[side])}</div>`
			: '';

	if (before && after && before.signature === after.signature) {
		return `<pre class="signature">${line('after', ' ', 'same')}</pre>`;
	}

	return `<pre class="signature">${line('before', '-', 'was')}${line('after', '+', 'now')}</pre>`;
}

/** Says in a sentence what happened to a thing, as HTML. */
function sayFate({ effect, before, after }) {
	const code = ({ name }) => `<code>${escapeHtml(name)}</code>`;

	if (!after) {
		return `${code(before)} is gone`;
	}

	if (!before) {
		return `${code(after)} is new`;
	}

	if (before.name !== after.name) {
		return `${code(before)} is now called ${code(after)}`;
	}

	if (effect === 'differs') {
		return `${code(after)} gives another result`;
	}

	return `${code(after)} ${before.signature === after.signature ? 'works differently' : 'has changed'}`;
}

/** Renders the links to the lines that define a thing on each commit. */
function renderLinks(pr, { before, after, stillWorks }) {
	const link = (text, sha, { file, lines }) =>
		`<a href="${fileUrl(pr.repo, sha, file, lines)}">${text}: <code>${escapeHtml(`${file}:${lines[0]}`)}</code></a>`;

	return [
		before && link('Before', pr.baseSha, before),
		after && link('After', pr.headSha, after),
		stillWorks && link('Old name still works', pr.headSha, stillWorks),
	]
		.filter(Boolean)
		.join('');
}

/** Renders one short call on both commits, with what differs marked. */
function renderCalls({ before, after } = {}) {
	const parts = partsOf(before, after);
	const figure = (when, text, name) =>
		text
			? `<figure class="${name}"><figcaption>${when}</figcaption><pre><code>${renderParts(text)}</code></pre></figure>`
			: '';

	return before || after
		? `<div class="calls">${figure('Your code before', parts.before, 'was')}${figure('Your code after', parts.after, 'now')}</div>`
		: '';
}

/** Renders one entry that asks something of a caller. */
function renderEntry(pr, entry, number) {
	const { effect, what, ifNothing, action, calls, stillThere } = entry;
	const { title, tone } = EFFECTS[effect];

	return `<article class="entry entry--${effect}" id="entry-${number}" tabindex="-1"><div class="row"><h3>${sayFate(entry)}</h3><span class="chip chip--${tone}">${title}</span></div>
<p>${inlineCode(what)}</p>
<dl><dt>If you do nothing</dt><dd>${inlineCode(ifNothing)}</dd><dt>Do this</dt><dd class="do">${inlineCode(action)}</dd></dl>
${renderCalls(calls)}
<details><summary>For reviewers: the definition on both commits</summary>${renderSignature(entry)}${stillThere ? `<p>The name is still in that file: ${inlineCode(stillThere)}</p>` : ''}<p class="row">${renderLinks(pr, entry)}</p></details></article>`;
}

/** Renders an entry that asks nothing of a caller, on one line. */
const renderSafe = (pr, entry) =>
	`<li class="entry--safe"><strong>${sayFate(entry)}.</strong> ${inlineCode(entry.what)} <span class="row">${renderLinks(pr, entry)}</span></li>`;

/** Goes from the list to an entry, also while a filter hides it. */
const goTo = (number) =>
	escapeHtml(
		`var a=document.querySelector('[name=effect][value=all]'),e=document.getElementById('entry-${number}');if(a)a.checked=true;e.scrollIntoView({block:'start'});e.focus({preventScroll:true})`,
	);

/** Renders who has to do what, one row for each entry. */
function renderList(entries, numberOf) {
	const rows = entries.map(
		(entry) =>
			`<tr><td><button type="button" onclick="${goTo(numberOf(entry))}">${inlineCode(entry.ifYou)}</button></td><td>${inlineCode(entry.action)}</td></tr>`,
	);

	return `<table class="act"><thead><tr><th scope="col">If you</th><th scope="col">Do this</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

/** Renders the answer to what a caller asks first: whether upgrading asks something of them. */
function renderAnswer(entries, numberOf) {
	const [breaking, different] = ASKS.map((effect) => entries.filter((entry) => entry.effect === effect));
	const some = (count) => (count === 1 ? 'this applies to you' : `one of these ${count} applies to you`);
	const answer =
		breaking.length > 0
			? `Upgrading needs a change in your code if ${some(breaking.length)}`
			: 'Upgrading breaks nothing in your code';
	const results =
		different.length > 0
			? `<h3>The same code gives another result if ${some(different.length)}</h3>${renderList(different, numberOf)}`
			: '';

	return `<section class="card contract"><h2>${answer}</h2>${breaking.length > 0 ? renderList(breaking, numberOf) : ''}${results}</section>`;
}

/** Groups the entries by what callers use them with. The group with the worst entry is first, and so it is inside each. */
function areasOf(entries) {
	const rank = ({ effect }) => ASKS.indexOf(effect);
	const sorted = entries.toSorted((one, other) => rank(one) - rank(other));

	return [...Map.groupBy(sorted, ({ where }) => where)];
}

/** Returns the effects that some entry has, worst first, each with its entries. */
const groupsOf = (entries) =>
	Object.keys(EFFECTS)
		.map((effect) => [effect, entries.filter((entry) => entry.effect === effect)])
		.filter(([, members]) => members.length > 0);

/**
 * Counts the entries by what they mean for a caller.
 *
 * @param {Entry[]} entries The entries.
 * @returns {string} For example `2 break callers, 1 is safe`.
 */
export function describeEffects(entries) {
	return groupsOf(entries)
		.map(([effect, { length }]) => `${length} ${EFFECTS[effect][length === 1 ? 'one' : 'many']}`)
		.join(', ');
}

/**
 * Renders the contract.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {{ summary: string, entries: Entry[] }} contract What changes for those who use the project.
 * @returns {string} HTML.
 */
export function renderContract(pr, { summary, entries }) {
	const asking = entries.filter(({ effect }) => ASKS.includes(effect));
	const safe = entries.filter(({ effect }) => effect === 'safe');
	const areas = areasOf(asking);
	const order = areas.flatMap(([, members]) => members);
	const numberOf = (entry) => order.indexOf(entry) + 1;
	const sections = [
		...areas.map(
			([where, members]) =>
				`<section class="area"><h2>${inlineCode(where)}</h2>${members.map((entry) => renderEntry(pr, entry, numberOf(entry))).join('')}</section>`,
		),
		...(safe.length > 0
			? [
					`<section class="area"><h2>Nothing to do for these</h2><ul class="safe">${safe.map((entry) => renderSafe(pr, entry)).join('')}</ul></section>`,
				]
			: []),
	].join('');
	const groups = groupsOf(entries);
	const counts = Object.fromEntries(
		[['all', entries], ...groups].map(([effect, { length }]) => [effect, ` <span class="muted">${length}</span>`]),
	);
	const filter = renderChoices(
		'effect',
		'What to show',
		{ all: 'All', ...Object.fromEntries(groups.map(([effect]) => [effect, EFFECTS[effect].title])) },
		'all',
		counts,
	);

	return renderPage(pr, {
		kind: 'Contract',
		heading: pr.title,
		summary,
		style: VIEWER_STYLE + CHOICES_STYLE + STYLE,
		body: `${renderAnswer(order, numberOf)}<section class="card contract">${groups.length > 1 ? renderViewer(filter, sections) : sections}</section>`,
		notes: [
			'Scripts checked that each name and signature stands in the linked lines. That nothing is missing from the list is the reading of the AI model.',
		],
	});
}
