// Explains the terms that a page uses, in a dialog with a list of them beside the one that is open. The first use of a term
// in the text opens the glossary at that term.
import { escapePattern } from '../../lib/core/text/guard.mjs';
import { LEAST_TOUCH, escapeHtml, handler, plural } from '../text/html.mjs';
import { escapeMarkdown } from '../text/markdown.mjs';
import { ENTRY_STYLE, idOf, renderEntry } from './entry.mjs';
import { IDEA_STYLE } from './idea.mjs';
import { SKILL_TERMS } from './skill-terms.mjs';

/**
 * A term and what it means.
 *
 * @typedef {object} Term
 * @property {string} term The term.
 * @property {string[]} [also] Other forms of it, such as `idempotency` for `idempotent`.
 * @property {string} simple What it means for somebody who writes no code.
 * @property {string} technical What it means for a developer. It names the sources on which a reader can go on.
 * @property {string} [example] An example, with the source that holds it. A term without such a source has none.
 * @property {import('./idea.mjs').Idea} [diagram] A drawing of the idea, where words alone do not carry it.
 */

/**
 * Style of the terms in the text, and of the glossary: a list beside the open term, and on a narrow screen either the list
 * or the term.
 */
export const GLOSSARY_STYLE = `
.term{color:inherit;text-decoration:underline dotted;text-decoration-color:var(--accent);text-decoration-thickness:2px;text-underline-offset:.2em;cursor:help}
.term:hover{color:var(--accent)}
.glossary{width:min(1120px,calc(100vw - 32px));max-width:none;padding:0;overflow:hidden;overscroll-behavior:contain}
.glossary[open]{display:grid;grid-template-rows:auto minmax(0,1fr)}
.glossary--many{height:min(800px,calc(100dvh - 32px))}
.glossary-head{display:flex;gap:12px;align-items:center;padding:12px 20px;border-bottom:1px solid var(--line)}
.glossary-head h2{flex:1;margin:0;font-size:16px}
.glossary-head .back{display:none}
.glossary-body{display:grid;grid-template-columns:minmax(0,1fr);min-height:0}
.glossary--many .glossary-body{grid-template-columns:248px minmax(0,1fr)}
.terms{display:grid;grid-template-rows:auto auto minmax(0,1fr);gap:10px;min-height:0;padding:16px 12px 0;border-right:1px solid var(--line);background:var(--inset)}
.search{display:grid;gap:6px;padding:0 4px;font-size:13px;font-weight:600}
.search input{width:100%;min-height:36px;padding:6px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--card);color:var(--fg);font:16px/1.4 system-ui,sans-serif}
.found{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:0 4px;font-size:13px}
.terms ul{display:grid;gap:2px;align-content:start;margin:0;padding:0 0 16px;list-style:none;overflow:auto;overscroll-behavior:contain}
.terms li[hidden],.found button[hidden]{display:none}
.terms li a{display:flex;align-items:center;min-height:36px;padding:6px 10px;border-radius:6px;color:var(--fg);text-decoration:none;overflow-wrap:anywhere}
.terms li a:hover{background:var(--card)}
.terms [aria-current]{background:var(--accent-bg);color:var(--accent);font-weight:600}
.entries{padding:22px 28px 28px;overflow:auto;overscroll-behavior:contain}
@media (max-width:700px){.glossary--many{width:100vw;height:100dvh;max-height:none;border:0;border-radius:0}.glossary--many .glossary-body{grid-template-columns:minmax(0,1fr)}.terms{border:0}.glossary[data-view=term] .terms,.glossary--many[data-view=list] .entries{display:none}.glossary[data-view=term] .back{display:inline-flex}.glossary[data-view=list] [aria-current]:not(:focus){background:none;color:var(--fg);font-weight:inherit}.glossary-head{padding-inline:16px}.entries{padding:18px 16px 24px}}
@media (pointer:coarse){.search input,.terms li a{min-height:${LEAST_TOUCH}px}}
${ENTRY_STYLE}${IDEA_STYLE}`;

/** Parts of a page in which no term is marked: code, controls, headings, drawings, and what a reader selects. */
const UNMARKED = new Set([
	'a',
	'button',
	'code',
	'dialog',
	'h1',
	'h2',
	'h3',
	'h4',
	'label',
	'legend',
	'pre',
	'summary',
	'svg',
]);

/** Classes of the parts of a page that are labels, and not sentences. */
const LABEL = /\bclass="[^"]*\b(?:about-kind|chip|kicker|sr|role|at)\b/;

/** Tags without an end. */
const VOID = new Set(['area', 'br', 'col', 'hr', 'img', 'input', 'meta', 'source', 'wbr']);

/** Returns whether a form is an abbreviation, which can be a word of its own in small letters, such as REST. */
const isAbbreviation = (form) => /\p{Lu}/u.test(form) && !/\p{Ll}/u.test(form);

/** Returns the source of a pattern that finds a form of a term, which matches in any case unless it is an abbreviation. */
function sourceOf(form) {
	const source = escapePattern(escapeHtml(form));

	return isAbbreviation(form)
		? source
		: source.replace(/\p{Cased}/gu, (letter) => `(?:${letter.toLowerCase()}|${letter.toUpperCase()})`);
}

/**
 * Returns a pattern that finds a term, in any of its forms and in the plural, as whole words. An abbreviation has to stand
 * there in capitals. It fits the text of HTML, where `&` is `&amp;`.
 *
 * @param {Term} term The term.
 * @returns {RegExp} The pattern, which matches the text of HTML.
 */
export function patternOf({ term, also = [] }) {
	const forms = [term, ...also].map(sourceOf).join('|');

	// HTML writes some characters by a name or a number, such as `&amp;` and `&#39;`, which are no words.
	return new RegExp(`(?<![\\p{L}\\p{N}_-]|&#?)(?:${forms})s?(?![\\p{L}\\p{N}_-])`, 'u');
}

/**
 * Marks the first use of each term in the text of a page.
 *
 * @param {string} html The page.
 * @param {Term[]} terms All terms.
 * @returns {{ html: string, used: Term[] }} The page, and the terms that it uses, in the order of the alphabet.
 */
export function markTerms(html, terms) {
	const waiting = new Map(terms.map((term) => [term, patternOf(term)]));
	const named = new Set();
	const open = [];
	const marked = html.split(/(<[^>]*>)/).map((part) => {
		const [, end, name, whole] = /^<(\/?)([a-z][a-z0-9]*)[^>]*?(\/?)>$/i.exec(part) ?? [];

		if (name) {
			const tag = name.toLowerCase();

			if (end) {
				open.length = Math.max(
					0,
					open.findLastIndex((entry) => entry.tag === tag),
				);
			} else if (!whole && !VOID.has(tag)) {
				open.push({ tag, isText: open.at(-1)?.isText !== false && !UNMARKED.has(tag) && !LABEL.test(part) });
			}

			return part;
		}

		const isCode = open.some(({ tag }) => tag === 'code' || tag === 'pre');

		return isCode ? part : markIn(part, open.at(-1)?.isText !== false, waiting, named);
	});
	const used = terms.filter((term) => named.has(term));

	return { html: marked.join(''), used: used.toSorted((one, other) => one.term.localeCompare(other.term, 'en')) };
}

/** Marks the terms in one piece of text, the first of them first, and takes each one off the terms that wait. */
function markIn(text, isText, waiting, named) {
	const found = [...waiting]
		.map(([term, pattern]) => ({ term, match: pattern.exec(text) }))
		.filter(({ match }) => match)
		// Of two terms that start at the same place, the longer one is meant.
		.toSorted((one, other) => one.match.index - other.match.index || other.match[0].length - one.match[0].length);

	found.forEach(({ term }) => named.add(term));

	if (!isText) {
		return text;
	}

	let result = '';
	let place = 0;

	for (const { term, match } of found) {
		if (match.index < place) {
			continue;
		}

		waiting.delete(term);
		result += `${text.slice(place, match.index)}<a class="term" href="#${idOf(term)}" data-term aria-haspopup="dialog">${match[0]}</a>`;
		place = match.index + match[0].length;
	}

	return result + text.slice(place);
}

/**
 * Runs in the page when the glossary changes to another term: shows that one alone, from its start, and marks it in the
 * list.
 */
function showTerm(event) {
	const dialog = event.currentTarget;

	// The search reports a change of its own when the reader leaves it.
	if (event.target !== dialog) {
		return;
	}

	const { shown } = dialog.dataset;

	for (const entry of dialog.querySelectorAll('.entry')) {
		entry.hidden = entry.id !== shown;
	}

	for (const link of dialog.querySelectorAll('.terms a')) {
		if (link.hash === `#${shown}`) {
			link.setAttribute('aria-current', 'true');
		} else {
			link.removeAttribute('aria-current');
		}
	}

	dialog.querySelector('.entries').scrollTop = 0;
}

/**
 * Runs in the page when the reader types in the search: leaves the terms that hold every word of it in any of their parts,
 * and shows the first of these whose name holds it.
 */
function searchTerms(event) {
	const dialog = event.target.closest('dialog');
	const typed = event.target.value.trim();
	const words = typed.toLowerCase().split(/\s+/);
	const links = [...dialog.querySelectorAll('.terms a')];
	const isIn = (text) => words.every((word) => text.toLowerCase().includes(word));

	for (const link of links) {
		link.parentNode.hidden = !isIn(document.getElementById(link.hash.slice(1)).textContent);
	}

	const left = links.filter((link) => !link.parentNode.hidden);
	const first = left.find((link) => isIn(link.textContent)) ?? left[0];

	dialog.querySelector('[role=status]').textContent =
		left.length === 0
			? `No term holds "${typed}".`
			: left.length === links.length
				? `${links.length} terms`
				: `${left.length} of ${links.length} terms`;
	dialog.querySelector('.found button').hidden = left.length > 0;

	if (typed && first) {
		dialog.dataset.shown = first.hash.slice(1);
		dialog.dispatchEvent(new Event('change'));
	}
}

/** Runs in the page: empties the search, and lets the reader type another word. */
function clearSearch(event) {
	const search = event.target.closest('dialog').querySelector('input');

	search.value = '';
	search.dispatchEvent(new Event('input'));
	search.focus();
}

/** Runs in the page on a narrow screen: goes back from a term to the list of all. */
function showList(event) {
	const dialog = event.target.closest('dialog');

	dialog.dataset.view = 'list';
	dialog.querySelector('[aria-current]').focus();
}

/**
 * Runs in the page on a click: opens the glossary, at the term that was selected if there was one. In an open glossary it
 * goes to that term.
 */
export function openGlossary(event) {
	const link = event.target.closest('[data-term]');

	if (!link || event.button > 0) {
		return;
	}

	event.preventDefault();

	const dialog = document.getElementById('glossary');
	const search = dialog.querySelector('input');
	const wasOpen = dialog.open;
	const wanted = link.hash?.slice(1);

	if (!wasOpen && search) {
		search.value = '';
		search.dispatchEvent(new Event('input'));
	}

	dialog.dataset.shown = wanted || dialog.querySelector('.entry').id;
	dialog.dataset.view = wanted ? 'term' : 'list';
	dialog.dispatchEvent(new Event('change'));

	if (!wasOpen) {
		dialog.showModal();
	}

	if (wanted) {
		// Beside its list, a term opens without taking the focus away from there.
		if (!wasOpen || !link.offsetParent) {
			document.getElementById(wanted).focus({ preventScroll: true });
		}
	} else {
		// On a touch screen, the focus in a search would cover half of the list with a keyboard.
		(search && !matchMedia('(pointer:coarse)').matches ? search : dialog.querySelector('h2')).focus();
	}
}

/** The button that opens the glossary. */
export const GLOSSARY_BUTTON =
	'<button type="button" class="press glossary-open" data-term aria-haspopup="dialog"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.500C6.500 2.500 4.500 2.200 1.500 2.500v10c3-.300 5 0 6.500 1 1.500-1 3.500-1.300 6.500-1v-10c-3-.300-5 0-6.500 1Zm0 0v10"/></svg>Glossary</button>';

/** Renders the list of the terms, with its search. */
function renderList(terms) {
	const links = terms.map(
		(term, index) =>
			`<li><a href="#${idOf(term)}" data-term${index === 0 ? ' aria-current="true"' : ''}>${escapeHtml(term.term)}</a></li>`,
	);

	return `<nav class="terms" aria-label="Terms"><label class="search">Search by any word<input type="search" autocomplete="off" spellcheck="false" oninput="${handler(searchTerms)}"></label><div class="found"><span class="muted" role="status">${plural(terms.length, 'term')}</span><button type="button" class="press" onclick="${handler(clearSearch)}" hidden>Show all terms</button></div><ul>${links.join('')}</ul></nav>`;
}

/**
 * Renders the glossary of a page. One term needs neither a list nor a search.
 *
 * @param {Parameters<typeof renderEntry>[0]} pr The repository of the pull request.
 * @param {Term[]} terms The terms that the page uses.
 * @param {Record<string, import('../page/sources.mjs').Source>} [sources] The sources by name.
 * @returns {string} HTML, empty without a term.
 */
export function renderGlossary(pr, terms, sources = {}) {
	if (terms.length === 0) {
		return '';
	}

	const hasList = terms.length > 1;
	const back = hasList
		? `<button type="button" class="press back" onclick="${handler(showList)}">All terms</button>`
		: '';

	return `<dialog class="glossary${hasList ? ' glossary--many' : ''}" id="glossary" aria-labelledby="glossary-title" closedby="any" data-view="list" onchange="${handler(showTerm)}"><div class="glossary-head">${back}<h2 id="glossary-title" tabindex="-1">Glossary</h2><button type="button" class="press" onclick="this.closest('dialog').close()">Close</button></div><div class="glossary-body">${hasList ? renderList(terms) : ''}<div class="entries" onscroll="document.getElementById('page').onscroll()">${terms.map((term, index) => renderEntry(pr, term, sources, index === 0)).join('')}</div></div></dialog>`;
}

/**
 * Returns every term that a page can explain: those that came with the data, and those of the scripts that the data does
 * not explain itself.
 *
 * @param {Term[]} [terms] The terms that came with the data.
 * @returns {Term[]} All terms.
 */
export function allTerms(terms = []) {
	return [
		...terms,
		...SKILL_TERMS.filter(({ term }) => !terms.some((own) => patternOf(own).exec(term)?.[0] === term)),
	];
}

/**
 * Returns the line that starts a term in Markdown.
 *
 * @param {Term} term The term.
 * @returns {string} Markdown.
 */
export const termLine = ({ term }) => `**${escapeMarkdown(term)}**\n- In simple words: `;

/**
 * Returns whether a page explains a term.
 *
 * @param {string} page HTML or Markdown.
 * @param {Term} term The term.
 * @returns {boolean} Whether it does.
 */
export const isExplained = (page, term) => page.includes(`id="${idOf(term)}"`) || page.includes(termLine(term));
