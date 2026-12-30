// Explains one term: in simple words first, then as a drawing where it has one, in technical words, and with an example.
// The pages on which a reader can go on stand at the end.
import { MARKER } from '../../lib/core/text/markers.mjs';
import { LEAST_TOUCH, MADE_UP, escapeHtml, inlineCode } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';
import { renderIdea } from './idea.mjs';

/** Style of one term. */
export const ENTRY_STYLE = `
.entry{display:grid;gap:20px;align-content:start}
.entry[hidden]{display:none}
.entry:focus{outline:none}
.entry:focus-visible h3{outline:2px solid var(--accent);outline-offset:4px;border-radius:2px}
.entry h3{font-size:22px;line-height:1.25;letter-spacing:-.01em;overflow-wrap:anywhere}
.entry h3+p{margin-top:2px;font-size:13px}
.entry h4{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 4px;color:var(--muted);font-size:13px;font-weight:600}
.entry .plain{font-size:17px;line-height:1.55}
.reads{display:grid;gap:6px;margin:0;padding:0;list-style:none}
.reads .link{overflow-wrap:anywhere}
@media (max-width:700px){.entry{gap:18px}.entry .plain{font-size:16px}}
@media (pointer:coarse){.reads .link{display:inline-flex;flex-wrap:wrap;align-items:center;min-height:${LEAST_TOUCH}px}.reads .link::before{top:calc(50% - .5em)}}
`;

/**
 * Returns the `id` of a term in the glossary, which no other term has and which an address holds as it is.
 *
 * @param {{ term: string }} term The term.
 * @returns {string} The `id`.
 */
export const idOf = ({ term }) =>
	`term-${term
		.toLowerCase()
		.replace(/[^a-z\d]/gu, (sign) => (sign === ' ' ? '-' : `_${sign.codePointAt(0).toString(16)}_`))}`;

/** Renders a part of a term under its name. */
const part = (name, html, label = '') => `<section><h4>${name}${label}</h4>${html}</section>`;

/** Lists the pages that a definition rests on, each once. */
function renderReads(pr, technical, sources) {
	const ids = new Set([...technical.matchAll(MARKER)].map(([, id]) => id));
	const found = [...ids].map((id) => sources[id]).filter((source) => source?.url);
	const links = found.map(({ url, name }) => `<li>${renderLink(pr, url, escapeHtml(name))}</li>`);

	return links.length > 0 ? part('Read more', `<ul class="reads">${links.join('')}</ul>`) : '';
}

/**
 * Renders one term.
 *
 * @param {Parameters<typeof renderLink>[0]} pr The repository of the pull request.
 * @param {import('./glossary.mjs').Term} term The term.
 * @param {Record<string, import('../page/sources.mjs').Source>} sources The sources by name.
 * @param {boolean} isShown Whether it is the one that the glossary shows at first.
 * @returns {string} HTML.
 */
export function renderEntry(pr, term, sources, isShown) {
	const { also = [], simple, technical, example, madeUp, diagram } = term;
	const id = idOf(term);
	const forms = also.length > 0 ? `<p class="muted">Also: ${escapeHtml(also.join(', '))}</p>` : '';

	return `<article class="entry" id="${id}" aria-labelledby="${id}-name" tabindex="-1"${isShown ? '' : ' hidden'}><div><h3 id="${id}-name">${escapeHtml(term.term)}</h3>${forms}</div>${part('In simple words', `<p class="plain">${inlineCode(simple)}</p>`)}${diagram ? renderIdea(diagram, `${id}-idea`) : ''}${part('Technical definition', `<p>${inlineCode(technical)}</p>`)}${part('Example', `<p>${inlineCode(example)}</p>`, madeUp ? MADE_UP : '')}${renderReads(pr, technical, sources)}</article>`;
}
