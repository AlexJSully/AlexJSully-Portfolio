// Names the software of others that this skill uses, and says which of it had a part in a page.
import { readFileSync } from 'node:fs';
import { renderFold } from '../parts/section.mjs';
import { escapeHtml } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';

/**
 * Something that others made.
 *
 * @typedef {object} ThirdParty
 * @property {string} name What it is called.
 * @property {string} version The version that was scanned, which is the only one that is used.
 * @property {string} licence Its licence.
 * @property {string} url Its source or its site.
 * @property {string} does What it does here, as the rest of a sentence about it.
 * @property {string} arrives How it gets onto the computer.
 * @property {string} reaches What it can reach.
 * @property {{ date: string, result: string }} scan When this version was scanned, and what came out.
 */

/** @type {ThirdParty[]} Everything that others made. */
export const THIRD_PARTY = JSON.parse(readFileSync(new URL('../../runtime/third-party.json', import.meta.url), 'utf8'));

/** Whether each of them had a part in a page, by its name. */
const IS_USED = {
	'highlight.js': ({ syntax }) => Object.keys(syntax ?? {}).length > 0,
	'playwright-core': usesBrowser,
	'Chromium headless shell': usesBrowser,
	FFmpeg: (pr, text, kind) => kind === 'Demo',
	Octicons: (pr, text) => text.includes('link--github'),
	'Visual diff report': (pr, text) => text.includes('class="compare"'),
};

/** Returns whether the page shows what the browser showed, or has the look of a page that it opened. */
function usesBrowser({ versions, look }) {
	return /headless Chromium/.test(versions ?? '') || look?.source === 'its running page';
}

/**
 * Splits everything that others made by whether it had a part in a page.
 *
 * @param {import('./page.mjs').PullRequest} pr What the page is drawn from.
 * @param {string} text The rest of the page.
 * @param {string} kind What the page is, for example `Code tour`.
 * @returns {{ used: ThirdParty[], others: ThirdParty[] }} Both parts.
 */
export function splitThirdParty(pr, text, kind) {
	const { true: used = [], false: others = [] } = Object.groupBy(THIRD_PARTY, ({ name }) =>
		IS_USED[name](pr, text, kind),
	);

	return { used, others };
}

/** Returns the name of something with its version. */
export const nameThirdParty = ({ name, version }) => `${name} ${version}`;

/** Returns the `id` of the entry that describes something. */
const idOf = ({ name }) => `made-by-others-${name.toLowerCase().replace(/[^a-z\d]+/g, '-')}`;

/** Says what something is for, what it can reach, and what its scan found. */
export const describeThirdParty = ({ licence, does, reaches, scan }) =>
	`${licence}. ${does}. It can reach: ${reaches.charAt(0).toLowerCase()}${reaches.slice(1)}. Scanned on ${scan.date}: ${scan.result.charAt(0).toLowerCase()}${scan.result.slice(1)}.`;

/**
 * Renders what others made as the description of a term.
 *
 * @param {import('./page.mjs').PullRequest} pr What the page is drawn from.
 * @param {string} text The rest of the page.
 * @param {string} kind What the page is.
 * @returns {string} HTML.
 */
export function renderThirdParty(pr, text, kind) {
	const { used, others } = splitThirdParty(pr, text, kind);
	const names = (some) =>
		some.map((each) => `<a href="#${idOf(each)}">${escapeHtml(nameThirdParty(each))}</a>`).join('; ');
	const rows = [...used, ...others].map(
		(each) =>
			`<li id="${idOf(each)}" tabindex="-1">${renderLink(pr, each.url, escapeHtml(nameThirdParty(each)))}: ${escapeHtml(describeThirdParty(each))}</li>`,
	);

	return [
		used.length > 0 ? `<p>Used for this page: ${names(used)}.</p>` : '',
		renderFold(
			'Licence, purpose, access and scan of each',
			`${others.length > 0 ? `<p>Part of the skill, and not used for this page: ${names(others)}.</p>` : ''}<ul>${rows.join('')}</ul>`,
		),
	].join('');
}
