// Says how an artifact was made: by which skill, with which AI model, and from what.
import { shortSha } from '../../lib/core/text/short-sha.mjs';
import { ON_FOCUS } from '../parts/tip.mjs';
import { LEAST_TOUCH, escapeHtml, inlineCode } from '../text/html.mjs';

/** Where the skill is published. */
const SKILL = 'https://github.com/AlexJSully/AlexJSully-Portfolio/tree/main/.claude/skills/create-pr-artifacts';

/** What the reason for an artifact says when the user asked for it. */
export const ASKED = 'asked';

/** The `id` of what a page says about its kind. */
const ABOUT = 'about-kind';

/** Style of the name of a kind, which opens a box about it. */
export const ORIGIN_STYLE = `
.kind{padding:2px 0;border:0;background:none;color:inherit;font:inherit;text-decoration:underline dotted var(--accent) 2px;text-underline-offset:.25em;cursor:help}
.kind:hover,.kind:active{color:var(--accent)}
@media (pointer:coarse){.kind{min-height:${LEAST_TOUCH}px}}
`;

/**
 * What each kind of artifact is called in a sentence, what it is and how to read it, and what the model and the scripts
 * each did.
 */
const KINDS = {
	'Visual diff': {
		noun: 'visual diff',
		reads: 'Shows the same screens before and after the change: drag the handle, or pick another view, to compare them.',
		shares: 'The model chose the states and wrote the text. Scripts ran both commits and took the screenshots.',
	},
	'Code tour': {
		noun: 'code tour',
		reads: 'Walks through the changed code in reading order: read each stop from top to bottom, with the reason beside its lines.',
		shares: 'The model chose the lines and wrote the text and any diagram. Scripts copied the code from GitHub.',
	},
	Architecture: {
		noun: 'architecture diagram',
		reads: 'Shows the parts of the system before and after the change: select a box, or press Next to follow one action through them.',
		shares: 'The model wrote the text and chose the boxes and arrows. Scripts drew them.',
	},
	Contract: {
		noun: 'contract',
		reads: 'Lists what the people who use the project have to change in their code: each row is one edit, and opens to show it as code.',
		shares: 'The model listed the changes and wrote the text. Scripts checked each name and signature against the code of its commit.',
	},
	Performance: {
		noun: 'performance report',
		reads: 'Compares measured time and size before and after the change: a result counts as faster or slower only when the runs show a clear difference.',
		shares: 'The model chose what to measure, and wrote the text and any benchmark whose source is shown. Scripts ran the code and took every figure from it.',
	},
	'Network calls': {
		noun: 'network comparison',
		reads: 'Compares the calls that the program makes before and after the change: read each row from left to right, in the order of the calls.',
		shares: 'The model chose the situations, and wrote the text and any synthetic data. Scripts ran the code and recorded every call.',
	},
	'Bug fix': {
		noun: 'bug fix',
		reads: 'Shows the same situations before and after the repair: read what is expected, then what each commit did.',
		shares: 'The model chose the situations, named the source of what is expected, and wrote the text and any synthetic data. Scripts ran both commits and checked what came out.',
	},
	Demo: {
		noun: 'demo',
		reads: 'Shows the change in use as a video: follow the numbered steps below it.',
		shares: 'The model chose the steps and wrote the text. Scripts ran the code and recorded the video.',
	},
};

/**
 * Returns what a kind of artifact is and how to read it, and why this one was made.
 *
 * @param {keyof typeof KINDS} kind What the artifact is.
 * @param {string} [chosen] Why it was made, or `asked`.
 * @returns {{ reads: string, why: string }} Two sentences. The second can hold code in backticks.
 */
export const explainKind = (kind, chosen = '') => ({
	reads: KINDS[kind].reads,
	why: chosen === ASKED ? 'The person who made this page asked for it.' : chosen,
});

/** Renders the name of a kind as a button that shows what `renderAbout` says. */
export const renderKind = (kind) =>
	`<button type="button" class="kind" data-about="${ABOUT}" aria-describedby="${ABOUT}"${ON_FOCUS}>${escapeHtml(kind)}</button>`;

/** Renders what the box about a kind shows, which stays hidden where it stands. */
export function renderAbout(kind, chosen) {
	const { reads, why } = explainKind(kind, chosen);

	return `<div class="${ABOUT}" id="${ABOUT}" hidden><p>${escapeHtml(reads)}</p>${why ? `<p><strong>Why this one:</strong> ${inlineCode(why)}</p>` : ''}</div>`;
}

/**
 * Describes how an artifact was made.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request, with the model that filled in the data.
 * @param {keyof typeof KINDS} kind What the artifact is.
 * @param {{ link: (text: string, url: string) => string, text: (value: string) => string }} format Writes a link and
 *     escapes a value, in the language of the artifact.
 * @returns {string} Four sentences.
 */
export function describeOrigin(pr, kind, { link, text }) {
	const { model = 'unknown', tool, effort } = pr.madeWith ?? {};
	const named = model.toLowerCase() === 'unknown' ? 'an AI model that did not give its name' : text(model);
	const compare = `https://github.com/${pr.repo}/compare/${pr.baseSha}...${pr.headSha}`;
	const { noun, shares } = KINDS[kind];

	return [
		`Made with AI by the ${link('create-pr-artifacts', SKILL)} skill, using ${named}${tool ? ` in ${text(tool)}` : ''}${effort ? ` (${text(effort)} thinking effort)` : ''}.`,
		`This ${noun} covers pull request ${link(`${text(pr.repo)} #${pr.number}`, `https://github.com/${pr.repo}/pull/${pr.number}`)}, from commit ${link(`${shortSha(pr.baseSha)} to ${shortSha(pr.headSha)}`, compare)}.`,
		shares,
	].join(' ');
}
