// Shows where each statement comes from, as a scientific paper does: a small number after it, a box with the quoted words
// for a reader who asks, and the list of all sources at the end of the page.
import { LEAST_TOUCH, escapeHtml, inlineCode, plural } from './html.mjs';
import { leadTo, renderLink } from './link.mjs';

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
 */

/** The `id` of what the scripts recorded for a page. */
export const RECORDED = 'recorded';

/** The `id` of the list of sources. */
const LIST = 'sources';

/** Style of the numbers, of the box about one, and of the list. */
export const SOURCE_STYLE = `
.cite{margin-left:1px;font-size:.74em;line-height:0;vertical-align:super;font-variant-numeric:tabular-nums;white-space:nowrap}
.cite a{position:relative;padding:0 2px;font-weight:600;text-decoration:none}
.cite a::after{content:"";position:absolute;inset:-9px -5px}
.cite a:hover{text-decoration:underline}
#preview{display:none;position:fixed;inset:auto;width:min(420px,calc(100vw - 16px));max-height:min(320px,60vh);margin:0;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--fg);box-shadow:0 6px 20px rgb(0 0 0/.18);font-size:13px;overflow:auto}
#preview:popover-open{display:block}
.sources{margin:0;padding-left:26px;display:grid;gap:12px}
.source{display:grid;gap:4px;min-width:0}
.source .where{overflow-wrap:anywhere}
.source blockquote{margin:0;padding:4px 10px;border-left:3px solid var(--line);white-space:pre-wrap;overflow-wrap:anywhere}
.source blockquote.code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
@media (pointer:coarse){#preview .link{display:inline-flex;align-items:center;min-height:${LEAST_TOUCH}px}}
@media print{#preview{display:none!important}}
`;

/** Returns where the number of a source leads: to its address, or to a place on the page. */
function addressOf({ kind, url }, number) {
	return url ?? (kind === 'run' ? `#${RECORDED}` : `#source-${number}`);
}

/** Renders one source, which the list and the box about a number both show. */
function renderSource(pr, source) {
	const { kind, name, url, quote, about } = source;
	const where =
		url || kind === 'run'
			? renderLink(pr, url ?? `#${RECORDED}`, escapeHtml(name))
			: `<span>${escapeHtml(name)}</span>`;
	const text = about ? `<span class="muted">${inlineCode(about)}</span>` : '';
	const words = quote
		? `<blockquote${kind === 'code' ? ' class="code" translate="no"' : ''}>${escapeHtml(quote)}</blockquote>`
		: '';

	return `<div class="source"><span class="where">${where}</span>${text}${words}</div>`;
}

/**
 * Gives every place that names a source its number, in the order of the page. A source that is used again keeps its number.
 * What a program printed can hold the same mark, such as `[^a-z]` in a pattern, so a mark without a source stays as it is.
 *
 * @param {Parameters<typeof renderLink>[0]} pr The repository of the pull request.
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

		return `<a${leadTo(pr, addressOf(source, number))} data-source="${number}" aria-label="Source ${number}: ${escapeHtml(source.name)}" onfocus="document.body.onpointerover(event)" onblur="document.body.onpointerout(event)">${number}</a>`;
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
				? `<h3 id="${LIST}">${plural(items.length, 'source')}</h3><ol class="sources">${items.join('')}</ol>`
				: '',
	};
}

/** The box about a source, which is empty until a reader points at a number. */
export const PREVIEW = '<div id="preview" popover="manual" role="group" aria-label="About this source"></div>';

/**
 * Runs in the page when a pointer or the keyboard reaches a number, or when a finger taps one: shows the source beside it.
 * An open box stays open while the pointer is on it.
 */
export function showSource(event) {
	const box = document.getElementById('preview');
	const link = event.target.closest('[data-source]');

	if (!box || (!link && !box.contains(event.target))) {
		return;
	}

	clearTimeout(box.closing);
	box.closing = null;

	// The keyboard focus that a tap brings has no pointer, and must not hide that it was a tap.
	if (event.pointerType) {
		box.byTouch = event.pointerType === 'touch';
	}

	// A finger that scrolls past a number touches it as well, so only a tap opens the box.
	if (!link || (event.pointerType === 'touch' && event.type !== 'click')) {
		return;
	}

	// What is outside an open dialog cannot be reached, so the box moves into the dialog that holds the number.
	const home = link.closest('dialog') ?? document.body;

	if (box.parentNode !== home) {
		home.append(box);
	}

	box.replaceChildren(document.querySelector(`#source-${link.dataset.source} .source`).cloneNode(true));

	if (!box.matches(':popover-open')) {
		box.showPopover();
	}

	const mark = link.getBoundingClientRect();
	const size = box.getBoundingClientRect();
	const below = mark.bottom + 8;
	const top = below + size.height > innerHeight - 8 ? mark.top - size.height - 8 : below;

	box.style.left = `${Math.max(8, Math.min(mark.left - 20, innerWidth - size.width - 8))}px`;
	box.style.top = `${Math.max(8, top)}px`;
}

/** Runs in the page when a pointer or the keyboard leaves something: closes the box a moment later, unless it is in use. */
export function leaveSource(event) {
	const box = document.getElementById('preview');

	if (!box?.matches(':popover-open') || box.closing || event.pointerType === 'touch') {
		return;
	}

	box.closing = setTimeout(() => {
		const reached = document.activeElement;

		box.closing = null;

		if (!reached.matches(':focus-visible') || !(box.contains(reached) || reached.dataset.source)) {
			box.hidePopover();
		}
	}, 250);
}

/** Runs in the page when a pointer goes down: closes the box when that is somewhere else. */
export function dropSource(event) {
	const box = document.getElementById('preview');

	if (box?.matches(':popover-open') && !box.contains(event.target) && !event.target.closest('[data-source]')) {
		box.hidePopover();
	}
}

/**
 * Runs in the page on a click: a tap on a number shows its source in place of opening it, and a link to a place on the
 * page goes there.
 */
export function followSource(event) {
	const box = document.getElementById('preview');
	const link = event.target.closest('a');

	if (event.defaultPrevented || !link) {
		return;
	}

	if (link.dataset.source && box.byTouch && event.detail > 0) {
		event.preventDefault();
		document.body.onpointerover({ type: 'click', pointerType: 'touch', target: link });

		return;
	}

	if (!link.getAttribute('href').startsWith('#')) {
		return;
	}

	const place = document.getElementById(link.getAttribute('href').slice(1));

	event.preventDefault();

	if (box?.matches(':popover-open')) {
		box.hidePopover();
	}

	// A place in a closed part of the page has no position until that part is open.
	for (let part = place; part; part = part.parentElement) {
		if (part.tagName === 'DETAILS') {
			part.open = true;
		}
	}

	place.closest('dialog')?.close();
	place.tabIndex = -1;
	place.focus({ preventScroll: true });
	place.scrollIntoView();
}

/** Runs in the page when a key goes down: Escape closes the box about a source, and nothing else. */
export function closeSource(event) {
	const box = document.getElementById('preview');

	if (event.key === 'Escape' && box?.matches(':popover-open')) {
		event.preventDefault();
		box.hidePopover();
	}
}
