// Names and draws what can happen to a record at a stage, and says in a few words how far it gets on both commits.
import { stageIds } from '../../lib/runs/read-stages.mjs';

/** Both commits, with what a reader calls each. */
export const COMMITS = [
	{ side: 'base', when: 'before' },
	{ side: 'head', when: 'after' },
];

/**
 * The sign of what happens to a record, and the words for it.
 *
 * @type {Record<import('../../lib/runs/read-stages.mjs').Step['is'], [string, string]>}
 */
export const STEPS = {
	passed: ['●', 'Gets through as it is'],
	altered: ['◆', 'Altered'],
	new: ['+', 'New here'],
	refused: ['✕', 'Refused'],
	left: ['−', 'Left out'],
	absent: ['', 'It does not get here'],
};

/** Style of the signs, and of the row of them that shows the whole way of a record. */
export const STEP_STYLE = `
.sign{position:relative;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--card);color:var(--muted);font:700 14px/1 system-ui,sans-serif}
.sign--altered{color:var(--changed)}.sign--new{color:var(--new)}.sign--refused{color:var(--worse)}.sign--left{color:var(--removed)}
.sign sup{position:absolute;left:14px;top:-3px;font-size:13px;color:var(--fg)}
.sign--absent{width:9px;height:9px;border:1px solid var(--muted)}
.strip{display:inline-flex;align-items:center;font-size:13px;color:var(--muted)}
.strip .sign{margin-left:9px}
.strip .sign+.sign::before{content:"";position:absolute;right:100%;top:calc(50% - 1px);width:9px;height:2px;background:var(--edge)}
.strip .sign--absent::before{display:none}
`;

/**
 * Draws the sign of a step.
 *
 * @param {keyof typeof STEPS} is What happens.
 * @param {number} [count] How often the record comes out.
 * @returns {string} HTML.
 */
export const renderMark = (is, count = 1) =>
	`<i class="sign sign--${is}" aria-hidden="true">${STEPS[is][0]}${count > 1 ? `<sup>${count}</sup>` : ''}</i>`;

/** Says how far a record gets on one commit. */
function sayEnd(record, side, stages) {
	const steps = stageIds(stages, side).map((id) => record[side][id].is);

	if (record.reaches[side]) {
		return [
			[steps[0] === 'absent', 'made by the code'],
			[steps.includes('altered'), 'altered'],
			[true, 'got through'],
		].find(([applies]) => applies)[1];
	}

	return [
		[steps.includes('refused'), 'refused'],
		[steps.includes('left'), 'left out'],
		[true, 'not there'],
	].find(([applies]) => applies)[1];
}

/**
 * Says how far a record gets on both commits.
 *
 * @param {ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>[number]} record The record.
 * @param {{ id: string, only?: 'base' | 'head' }[]} stages The stages.
 * @returns {string} For example `got through before, refused after`.
 */
export function sayWay(record, stages) {
	const [before, after] = COMMITS.map(({ side }) => sayEnd(record, side, stages));

	if (before !== after) {
		return `${before} before, ${after} after`;
	}

	return `${after} before and after${record.isAlike ? '' : ', but not in the same way'}`;
}

/**
 * Draws the way of a record through the stages of one commit as a row of signs.
 *
 * @param {ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>[number]} record The record.
 * @param {{ id: string, only?: 'base' | 'head' }[]} stages The stages.
 * @param {{ side: 'base' | 'head', when: string }} commit One of {@link COMMITS}.
 * @returns {string} HTML, which a screen reader leaves out.
 */
export function renderStrip(record, stages, { side, when }) {
	const marks = stageIds(stages, side).map((id) => renderMark(record[side][id].is, record[side][id].count));

	return `<span class="strip" aria-hidden="true">${when}${marks.join('')}</span>`;
}
