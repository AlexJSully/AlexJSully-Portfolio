// Shows what the code of a caller gave before and after the pull request, and with its edit, as the scripts recorded it.
import { endsInError } from '../../lib/runs/caller-runs.mjs';
import { renderChip } from '../colours/chip.mjs';
import { cutOutputs, markSynthetic, renderWay } from '../parts/situation.mjs';
import { inlineCode } from '../text/html.mjs';
import { placeOfText, renderBeside } from '../text/marked-lines.mjs';

/** Style of the blocks beside each other. */
export const OUTCOME_STYLE = `
.outs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px;align-items:start}
.out{min-width:0}
.out h5{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;min-height:24px}
.out .lines{grid-template-columns:minmax(0,1fr);max-height:420px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.outcome .way{margin:8px 0 0}
.outcome .way + .way{margin-top:2px}
`;

/** Renders two texts beside each other, cut to where they differ. */
function renderPair(older, newer, name) {
	const { before, after } = cutOutputs(older.text, newer.text);

	return renderBeside(before || '(nothing)', after || '(nothing)', {
		name,
		before: placeOfText(before),
		after: placeOfText(after),
	});
}

/** Renders one block with its heading. */
const renderOut = (heading, given, html) =>
	`<div class="out"><h5>${heading}${endsInError(given) ? renderChip('worse', 'Ends with an error') : ''}</h5>${html}</div>`;

/** Renders what the edited code gave, or says which of the other two it is the same as. */
function renderEdited({ before, after, edited }, name) {
	const same = [
		[before, 'The same as before this pull request.'],
		[after, 'The same as without the edit.'],
	].find(([given]) => given.text === edited.text);

	return renderOut(
		'After it, with your edit',
		edited,
		same ? `<p>${same[1]}</p>` : renderPair(before, edited, name).after,
	);
}

/** Says why nothing was recorded. */
const sayMissing = ({ outcome }) =>
	outcome.notRun
		? `What comes out was not recorded: ${outcome.notRun}`
		: 'What comes out was not recorded, because the code of this pull request did not run.';

/**
 * Renders what the code of a caller gave, or why nobody knows.
 *
 * @param {Record<string, any>} run The run, with the scene and the screen of its pages.
 * @param {import('./contract.mjs').Entry} entry The entry, with what was `recorded` for it.
 * @param {{ services: import('../../lib/runs/stand-in.mjs').Service[], files: { path: string, text: string }[] }} given What
 *     the code of a caller was given.
 * @param {number} number The number of the entry on the page.
 * @returns {string} HTML.
 */
export function renderOutcome(run, entry, given, number) {
	const { recorded, outcome } = entry;

	if (!recorded) {
		return `<p class="muted">${inlineCode(sayMissing(entry))}</p>`;
	}

	const { before, after, edited } = recorded;
	const name = `what comes out, change ${number}`;
	const pair = renderPair(before, after, name);
	const withEdit = edited ? renderWay(outcome.edited, run, 'With your edit: ') : '';

	return `<div class="outcome">${markSynthetic(given, outcome.unchanged)}<div class="outs">${renderOut('Before this pull request', before, pair.before)}${renderOut('After it, if you change nothing', after, pair.after)}${edited ? renderEdited(recorded, `${name}, with the edit`) : ''}</div>${renderWay(outcome.unchanged, run)}${withEdit}</div>`;
}
