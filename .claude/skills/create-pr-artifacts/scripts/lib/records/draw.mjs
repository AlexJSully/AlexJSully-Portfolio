// Draws the page of an artifact from its record alone, so that the same record always gives the same bytes.
import { drawArchitecture } from '../builders/architecture.mjs';
import { drawBugFix } from '../builders/bug-fix.mjs';
import { drawCodeTour } from '../builders/code-tour.mjs';
import { drawContract } from '../builders/contract.mjs';
import { drawDemo } from '../builders/demo.mjs';
import { drawNetwork } from '../builders/network.mjs';
import { drawPerformance } from '../builders/performance.mjs';
import { drawVisualDiff } from '../builders/visual-diff.mjs';

/** What draws each artifact. */
const DRAW = {
	'visual-diff': drawVisualDiff,
	'code-tour': drawCodeTour,
	architecture: drawArchitecture,
	contract: drawContract,
	performance: drawPerformance,
	network: drawNetwork,
	'bug-fix': drawBugFix,
	demo: drawDemo,
};

/**
 * Returns the name of the file that an artifact is published from. GitHub plays a video only in Markdown.
 *
 * @param {string} name The artifact.
 * @returns {string} The name of the file.
 */
export const fileNameOf = (name) => `${name}.${name === 'demo' ? 'md' : 'html'}`;

/**
 * Draws a page.
 *
 * @param {import('./record.mjs').PageRecord} record What the page is drawn from.
 * @param {import('../../render/page/page.mjs').PullRequest['audit']} [audit] Who checked it. A page without it is a draft.
 * @param {import('../../render/text/code.mjs').Wanted[]} [wanted] Takes the code on the page that could have colours.
 * @returns {string} HTML, or Markdown for a demo.
 */
export const drawRecord = ({ name, pr, form, measured }, audit, wanted) =>
	DRAW[name]({ ...pr, audit, wanted, chosen: form.chosen }, form, measured);
