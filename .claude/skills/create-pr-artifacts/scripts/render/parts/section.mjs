// Renders the sections of a page, each with its heading as the control that collapses it, and the parts inside them that
// open on demand.
import { LEAST_TOUCH } from '../text/html.mjs';

/** The class of a section that `Collapse all` closes. */
const PART = 'part';

/** Style of everything that opens and closes. Print shows all of it. */
export const SECTION_STYLE = `
summary{display:flex;align-items:center;gap:8px;width:fit-content;max-width:100%;min-height:28px;padding:2px 8px 2px 4px;border-radius:6px;list-style:none;font-weight:600;cursor:pointer}
summary::-webkit-details-marker{display:none}
summary::before{content:"";flex:none;width:7px;height:7px;margin:0 3px 0 4px;border:solid currentColor;border-width:0 2px 2px 0;transform:translate(-1px) rotate(-45deg)}
details[open]>summary::before{transform:translateY(-2px) rotate(45deg)}
summary :is(h2,h3){margin:0}
.${PART}>summary{width:auto;margin:-10px -14px;padding:8px 14px 8px 10px;border-radius:9px}
.${PART}[open]>summary{margin-bottom:6px}
.${PART}>summary::before{color:var(--muted)}
.fold{margin-top:12px}
.fold[open]>summary{margin-bottom:8px}
@media (pointer:coarse){summary{min-height:${LEAST_TOUCH}px}.fold{margin-top:2px}}
@media (prefers-reduced-motion:no-preference){summary::before{transition:transform .15s}}
@media print{details::details-content{content-visibility:visible!important;display:block!important;height:auto!important}summary::before{display:none}}
`;

/**
 * Renders a section of a page in a card, which is open at first. Its heading collapses it.
 *
 * @param {string} heading The heading, as HTML.
 * @param {string} body What it holds, as HTML.
 * @param {{ id?: string, className?: string, level?: 2 | 3 }} [options] Its `id`, more classes of the card, and the level
 *     of its heading.
 * @returns {string} HTML.
 */
export function renderSection(heading, body, { id, className = '', level = 2 } = {}) {
	return `<section class="card${className ? ` ${className}` : ''}"${id ? ` id="${id}"` : ''}><details class="${PART}" open><summary><h${level}>${heading}</h${level}></summary><div class="section-body">${body}</div></details></section>`;
}

/**
 * Renders a part of a section that a reader can close, or that opens on demand. What a page is about is open at first, and
 * what a reader only looks up is closed.
 *
 * @param {string} label What it is, as HTML.
 * @param {string} body What it holds, as HTML.
 * @param {{ id?: string, isOpen?: boolean, className?: string }} [options] Its `id`, whether it is open at first, and more
 *     classes.
 * @returns {string} HTML.
 */
export function renderFold(label, body, { id, isOpen = false, className = '' } = {}) {
	// The control lays its children out in a row, so words with a tag among them stand in one element, as a heading does.
	const words = label.includes('<') && !label.startsWith('<h') ? `<span>${label}</span>` : label;

	return `<details class="fold${className ? ` ${className}` : ''}"${id ? ` id="${id}"` : ''}${isOpen ? ' open' : ''}><summary>${words}</summary>${body}</details>`;
}

/** The buttons that collapse every section of a page and open all that it holds. */
export const FOLD_BUTTONS =
	'<div class="row" role="group" aria-label="Sections"><button type="button" class="press" data-fold="close">Collapse all</button><button type="button" class="press" data-fold="open">Expand all</button></div>';

/**
 * Runs in the page on a click on one of these buttons. Collapsing leaves each section as it is inside, and expanding opens
 * also what is closed at first.
 */
export function foldAll(event) {
	const wanted = event.target.closest('[data-fold]')?.dataset.fold;

	if (!wanted) {
		return;
	}

	const isOpen = wanted === 'open';

	document.querySelectorAll(isOpen ? 'main details' : 'main details.part').forEach((part) => {
		part.open = isOpen;
	});
}
