// Names and draws what can happen to a record at a stage, for the lanes and for the story of each record.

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
	absent: ['', 'Not there'],
};

/** Style of the signs. */
export const STEP_STYLE = `
.sign{position:relative;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--card);color:var(--muted);font:700 14px/1 system-ui,sans-serif}
.sign--altered{color:var(--changed)}.sign--new{color:var(--new)}.sign--refused{color:var(--worse)}.sign--left{color:var(--removed)}
.sign sup{position:absolute;left:14px;top:-3px;font-size:13px;color:var(--fg)}
.sign--absent{width:9px;height:9px;border:1px solid var(--muted)}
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
