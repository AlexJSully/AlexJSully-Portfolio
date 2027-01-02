// Lists the requests that a page makes on one commit only, or more often there, beside the figures that count them.
import { renderSection } from '../parts/section.mjs';
import { escapeHtml, plural, scrollable } from '../text/html.mjs';
import { formatCount } from './figures.mjs';

/** The most requests that the page lists, and the most that a sentence names. */
const MOST_LISTED = 40;
const MOST_NAMED = 8;

/** When a page makes a request. */
const PHASES = { loading: 'Loading', using: 'Using the page' };

/** Returns how much more or less often a request is made. */
const changeOf = ({ base, head }) => head - base;

/** Puts what changed most first. */
const byChange = (requests) =>
	requests.toSorted(
		(one, other) => Math.abs(changeOf(other)) - Math.abs(changeOf(one)) || (one.name < other.name ? -1 : 1),
	);

/** Says what happened to a request. */
function sayChange({ base, head }) {
	if (base === 0) {
		return 'added';
	}

	if (head === 0) {
		return 'removed';
	}

	return head > base ? 'more often' : 'less often';
}

/**
 * Says which requests differ, for the person who decides what to do about them.
 *
 * @param {import('../../lib/measure/measure-page.mjs').OtherRequest[]} requests The requests.
 * @returns {string[]} One text for each, such as `loading: script /a.js, 0 before and 1 after`, and how many more there are.
 */
export function describeRequests(requests) {
	const named = byChange(requests)
		.slice(0, MOST_NAMED)
		.map(
			({ phase, type, name, base, head }) =>
				`${PHASES[phase].toLowerCase()}: ${type} ${name}, ${formatCount(base)} before and ${formatCount(head)} after`,
		);
	const more = requests.length - named.length;

	return more > 0 ? [...named, `${plural(more, 'more request')}`] : named;
}

/**
 * Renders the requests that differ, by when they are made, their type and their file.
 *
 * @param {import('../../lib/measure/measure-page.mjs').OtherRequest[]} [requests] The requests.
 * @returns {string} HTML, empty when both commits make the same.
 */
export function renderRequests(requests = []) {
	if (requests.length === 0) {
		return '';
	}

	const shown = byChange(requests).slice(0, MOST_LISTED);
	const more = requests.length - shown.length;
	const rows = shown.map((request) => {
		const { phase, type, name, base, head } = request;

		return `<tr><th scope="row"><code translate="no">${escapeHtml(name)}</code></th><td>${escapeHtml(type)}</td><td>${PHASES[phase]}</td><td class="num">${formatCount(base)}</td><td class="num">${formatCount(head)}</td><td>${sayChange(request)}</td></tr>`;
	});
	const heading = 'Requests that differ';

	return renderSection(
		heading,
		`<p class="muted">Each of these is made in every run of one commit more often than in any run of the other. A star stands for the part of a name that a build makes up, so a file that only got another name is listed as removed and added.</p><div class="scroll"${scrollable(heading)}><table><thead><tr><th>Address</th><th>Type</th><th>When</th><th class="num">Before</th><th class="num">After</th><th>Change</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>${more > 0 ? `<p class="muted">${plural(more, 'more request')} differ.</p>` : ''}`,
	);
}
