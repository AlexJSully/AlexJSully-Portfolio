// Draws links. An icon tells where each one leads, and one that leaves the repository is marked and asks first. Every
// icon is in the page itself, so that no other site learns who reads it.
import { readFileSync } from 'node:fs';
import { LEAST_TOUCH, escapeHtml } from './html.mjs';

/** GitHub's own mark, which `vendor/octicons/SOURCE.txt` describes. */
const GITHUB = readFileSync(new URL('../../vendor/octicons/mark-github-16.svg', import.meta.url), 'utf8').trim();

/** A globe, for every site without an icon of its own here. */
const GLOBE =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.25"><path d="M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM2 8h12M8 2c3.4 3.3 3.4 8.7 0 12M8 2C4.600 5.300 4.600 10.700 8 14"/></svg>';

/** An arrow to another place on the page. */
const HERE =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.75"><path d="M8 2.500v10.500M3.500 8.500 8 13l4.500-4.500"/></svg>';

/** Returns a drawing as an address that a style can hold without quotes. */
const drawing = (svg) => `url(data:image/svg+xml,${encodeURIComponent(svg).replaceAll("'", '%27')})`;

/** Style of links, of their icons, and of the question before one that leaves the repository. */
export const LINK_STYLE = `
.link{position:relative;padding-left:1.35em}
.link::before{content:"";position:absolute;left:0;top:.1em;width:1em;height:1em;background:var(--tint);mask:var(--icon) center/contain no-repeat}
:is(.row>.link,a.where)::before{top:calc((1lh - 1em)/2)}
a.where{display:inline-block;font-size:13px;line-height:24px;overflow-wrap:anywhere}
.link--github{--icon:${drawing(GITHUB)};--tint:light-dark(#000,#fff)}
.link--web{--icon:${drawing(GLOBE)};--tint:light-dark(hsl(var(--hue) 60% 34%),hsl(var(--hue) 55% 72%))}
.link--here{--icon:${drawing(HERE)};--tint:currentColor}
.outside{margin-left:.4em;padding:0 5px;border-radius:4px;background:var(--attention);color:var(--on-attention);font-size:13px;font-weight:600;white-space:nowrap}
dialog{max-width:min(560px,calc(100vw - 24px));max-height:calc(100dvh - 24px);padding:18px 20px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--fg);overflow:auto}
dialog::backdrop{background:rgb(0 0 0/.5)}
dialog:modal{overscroll-behavior:contain}
.press{display:inline-flex;align-items:center;gap:7px;min-height:32px;padding:4px 14px;border:1px solid var(--edge);border-radius:6px;background:var(--inset);color:var(--fg);font:600 13px/1.5 system-ui,sans-serif;text-decoration:none;cursor:pointer}
.press:hover{border-color:var(--accent);background:var(--accent-bg)}
.press:active{background:var(--accent-bg)}
.leave p{margin-bottom:12px}
.leave code{display:block;padding:8px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--inset);user-select:all}
@media (pointer:coarse){.press{min-height:${LEAST_TOUCH}px}}
@media (forced-colors:active){.link::before{forced-color-adjust:none;--tint:LinkText}}
`;

/**
 * Returns a hue for a site, the same one everywhere, so that a reader knows its globe again.
 *
 * @param {string} host Name of the site.
 * @returns {number} A hue in degrees.
 */
export function hueOf(host) {
	let hash = 2166136261;

	for (const letter of host.toLowerCase().replace(/^www\./, '')) {
		hash = Math.imul(hash ^ letter.codePointAt(0), 16777619);
	}

	return Math.abs(hash) % 360;
}

/**
 * Returns whether an address leaves the repository of a pull request.
 *
 * @param {string} href The address. One that starts with `#` stays on the page.
 * @param {string} repo `owner/name`.
 * @returns {boolean} Whether it does.
 */
export function isOutside(href, repo) {
	const own = `https://github.com/${repo}`.toLowerCase();
	const address = href.toLowerCase();

	return !href.startsWith('#') && address !== own && !address.startsWith(`${own}/`);
}

/** Returns the class of an address's icon, with the colour of its globe where it has one. */
function iconOf(href, site) {
	if (href.startsWith('#')) {
		return { icon: 'link--here' };
	}

	const { hostname } = new URL(href);

	if (hostname === 'github.com') {
		return { icon: 'link--github' };
	}

	return hostname === site ? { icon: 'link--site' } : { icon: 'link--web', hue: hueOf(hostname) };
}

/**
 * Returns the attributes that lead to an address. A link to another page opens in a new tab and does not tell that page
 * where the reader came from. One that leaves the repository carries the mark that `askBeforeLeaving` looks for.
 *
 * @param {{ repo: string }} pr The repository.
 * @param {string} href The address, or the `id` of a place on the page after a `#`.
 * @returns {string} Attributes, with a space before them.
 */
export function leadTo({ repo }, href) {
	const away = href.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"';

	return ` href="${escapeHtml(href)}"${away}${isOutside(href, repo) ? ' data-outside' : ''}`;
}

/**
 * Renders a link with the icon of the place that it leads to. One that leaves the repository says so, and asks before it
 * opens.
 *
 * @param {{ repo: string, site?: { host: string } | null }} pr The repository, and the project's own site if it has one.
 * @param {string} href The address, or the `id` of a place on the page after a `#`.
 * @param {string} html What the link says.
 * @param {string} [className] More classes for it.
 * @returns {string} HTML.
 */
export function renderLink(pr, href, html, className = '') {
	const { icon, hue } = iconOf(href, pr.site?.host);
	const classes = ['link', icon, className].filter(Boolean).join(' ');
	const tint = hue === undefined ? '' : ` style="--hue:${hue}"`;
	const mark = isOutside(href, pr.repo) ? '<small class="outside">external</small>' : '';

	return `<a class="${classes}"${tint}${leadTo(pr, href)}>${html}${mark}</a>`;
}

/**
 * Returns the style of the icon of the project's own site, which links to that site carry.
 *
 * @param {{ icon: string } | null | undefined} site The site, with its icon as a `data:` address.
 * @returns {string} CSS, empty without a site.
 */
export function siteStyle(site) {
	return site
		? `\n.link--site::before{background:url(${site.icon}) center/contain no-repeat;mask:none}@media (forced-colors:active){.link--site::before{forced-color-adjust:none}}`
		: '';
}

/**
 * Runs in the page when a link is clicked, with the middle button too: shows where one that leaves the repository leads,
 * and opens nothing until the reader says so.
 */
export function askBeforeLeaving(event) {
	const link = event.target.closest('a[data-outside]');

	if (!link || event.defaultPrevented || event.button > 1) {
		return;
	}

	event.preventDefault();

	const dialog = document.getElementById('leave');
	const go = dialog.querySelector('a');
	const box = document.getElementById('preview');

	// Escape closes an open box first, and then the question would need it twice.
	if (box?.matches(':popover-open')) {
		box.hidePopover();
	}

	dialog.querySelector('code').textContent = link.href;
	go.href = link.href;
	go.textContent = `Open ${link.hostname}`;
	dialog.showModal();
}

/**
 * Renders the question before a link that leaves the repository.
 *
 * @param {string} repo `owner/name`.
 * @returns {string} HTML.
 */
export function renderLeave(repo) {
	const close = "this.closest('dialog').close()";

	return `<dialog class="leave" id="leave" aria-labelledby="leave-title" aria-describedby="leave-why" closedby="any"><h2 id="leave-title">This link leaves the pull request</h2><p id="leave-why">It leads outside ${escapeHtml(repo)}. The site was not checked for this page, and it may be dangerous.</p><p><code translate="no"></code></p><div class="row"><button type="button" class="press" onclick="${close}">Stay here</button><a class="press" href="#leave" target="_blank" rel="noopener noreferrer" onclick="${close}">Open</a></div></dialog>`;
}
