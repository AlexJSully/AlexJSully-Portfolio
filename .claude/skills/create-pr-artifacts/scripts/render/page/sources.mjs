// Shows where each statement comes from, as a scientific paper does: a small number after it, a box with the quoted words
// for a reader who asks, and the list of all sources at the end of the page.
import { renderFold } from '../parts/section.mjs';
import { ON_FOCUS } from '../parts/tip.mjs';
import { holdCode } from '../text/code.mjs';
import { escapeHtml, inlineCode, plural } from '../text/html.mjs';
import { leadTo, renderLink } from '../text/link.mjs';

/**
 * Where a statement comes from, after a script found it there.
 *
 * @typedef {object} Source
 * @property {'code' | 'docs' | 'author' | 'nothing' | 'run' | 'site'} kind What it is: lines of a commit, words of
 *     documentation, words of the author, a search that found nothing, what the scripts recorded for this page, or another
 *     site.
 * @property {string} name What a reader calls it, such as `src/retry.ts, line 12`.
 * @property {string} [url] Its address, where it has one.
 * @property {string} [quote] The exact words in it.
 * @property {string} [about] What to know about it, with code in backticks.
 * @property {import('../text/code.mjs').CodePlace} [place] Where the quoted lines are, when they are code.
 */

/** The `id` of what the scripts recorded for a page. */
export const RECORDED = 'recorded';

/** The `id` of the list of sources. */
const LIST = 'sources';

/** Style of the numbers, of what stands in the box about one, and of the list. */
export const SOURCE_STYLE = `
.cite{margin-left:1px;font-size:max(12px,.74em);line-height:0;vertical-align:super;font-variant-numeric:tabular-nums;white-space:nowrap}
.cite a{position:relative;padding:0 2px;font-weight:600;text-decoration:none}
.cite a::after{content:"";position:absolute;inset:-9px -6px}
.cite a+a{margin-left:12px}
.cite a:hover{text-decoration:underline}
.sources{margin:0;padding-left:26px;display:grid;gap:12px}
.source{display:grid;gap:4px;min-width:0}
.source .where{overflow-wrap:anywhere}
.source blockquote{margin:0;padding:4px 10px;border-left:3px solid var(--line);white-space:pre-wrap;overflow-wrap:anywhere}
.source blockquote.code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px}
`;

/**
 * Counts the sources that a page names: those of the pull request, and those of the terms that the glossary explains for any
 * project.
 *
 * @param {string[]} ids The names of the sources.
 * @param {Record<string, Source>} [own] The sources of the pull request.
 * @returns {string} For example `7 sources: 4 for this change, 3 for general terms`.
 */
export function countSources(ids, own = {}) {
	const ours = ids.filter((id) => Object.hasOwn(own, id)).length;
	const all = plural(ids.length, 'source');

	if (ours === ids.length) {
		return `${all} for this change`;
	}

	return ours === 0
		? `${all} for general terms`
		: `${all}: ${ours} for this change, ${ids.length - ours} for general terms`;
}

/** Returns where the number of a source leads: to its address, or to a place on the page. */
function addressOf({ kind, url }, number) {
	return url ?? (kind === 'run' ? `#${RECORDED}` : `#source-${number}`);
}

/** Renders one source, which the list and the box about a number both show. */
function renderSource(pr, source) {
	const { kind, name, url, quote, about, place } = source;
	const where =
		url || kind === 'run'
			? renderLink(pr, url ?? `#${RECORDED}`, escapeHtml(name))
			: `<span>${escapeHtml(name)}</span>`;
	const text = about ? `<span class="muted">${inlineCode(about)}</span>` : '';
	const words = quote
		? `<blockquote${kind === 'code' ? ' class="code" translate="no"' : ''}>${place ? holdCode(place, escapeHtml(quote)) : escapeHtml(quote)}</blockquote>`
		: '';

	return `<div class="source"><span class="where">${where}</span>${text}${words}</div>`;
}

/**
 * Gives every place that names a source its number, in the order of the page. A source that is used again keeps its number.
 * What a program printed can hold the same mark, such as `[^a-z]` in a pattern, so a mark without a source stays as it is.
 *
 * @param {Parameters<typeof renderLink>[0] & { sources?: Record<string, Source> }} pr The repository of the pull request, and
 *     its own sources.
 * @param {string} html The page, with places that `inlineCode` left.
 * @param {Record<string, Source>} sources The sources by name.
 * @returns {{ html: string, list: string }} The page with numbers, and the list of the sources that it uses.
 */
export function numberSources(pr, html, sources) {
	const numbers = new Map();
	const link = (id) => {
		const source = sources[id];

		if (!numbers.has(id)) {
			numbers.set(id, numbers.size + 1);
		}

		const number = numbers.get(id);
		const words = source.quote || source.about ? ` aria-describedby="source-${number}"` : '';

		return `<a${leadTo(pr, addressOf(source, number))} data-source="${number}"${words} aria-label="Source ${number}: ${escapeHtml(source.name)}"${ON_FOCUS}>${number}</a>`;
	};
	const numbered = html.replace(/(?:<sup data-cite="[^"]+"><\/sup>\s*)+/g, (places) => {
		const ids = [...places.matchAll(/data-cite="([^"]+)"/g)].map(([, id]) => id);
		const known = ids.filter((id) => Object.hasOwn(sources, id));
		const others = ids.filter((id) => !known.includes(id)).map((id) => `[^${id}]`);
		const cited = known.length > 0 ? `<sup class="cite">${known.map(link).join(' ')}</sup>` : '';

		return `${others.join('')}${cited}${/\s$/.test(places) ? ' ' : ''}`;
	});
	const items = [...numbers].map(([id, number]) => `<li id="source-${number}">${renderSource(pr, sources[id])}</li>`);

	return {
		html: numbered,
		list:
			items.length > 0
				? renderFold(
						countSources([...numbers.keys()], pr.sources),
						`<ol class="sources">${items.join('')}</ol>`,
						{ id: LIST },
					)
				: '',
	};
}

/**
 * Runs in the page on a click: a link or a button to a place on the page goes there, and opens the closed parts of the
 * page that hold it.
 */
export function followLink(event) {
	const box = document.getElementById('preview');
	const link = event.target.closest('a,[data-go]');
	const wanted = link?.dataset.go ?? link?.getAttribute('href');

	if (event.defaultPrevented || !wanted || !(link.dataset.go || wanted.startsWith('#'))) {
		return;
	}

	const place = document.getElementById(wanted.replace(/^#/, ''));

	if (!place) {
		return;
	}

	event.preventDefault();

	if (box?.matches(':popover-open')) {
		box.hidePopover();
	}

	// A place in a closed part of the page has no position until that part is open.
	for (let part = place.querySelector(':scope>details.part') ?? place; part; part = part.parentElement) {
		if (part.tagName === 'DETAILS') {
			part.open = true;
		}
	}

	// What opens and closes takes the focus on its heading, which the keyboard reaches by itself.
	const reached = place.tagName === 'DETAILS' ? place.querySelector('summary') : place;

	// What is outside an open dialog cannot be reached. The link can be in the box above the dialog.
	for (const dialog of document.querySelectorAll('dialog[open]')) {
		if (!dialog.contains(place)) {
			dialog.close();
		}
	}

	if (reached === place) {
		place.tabIndex = -1;
	}

	reached.focus({ preventScroll: true });
	place.scrollIntoView();
}
