// Keeps the controls of something long in view, in a bar that sticks to the top for as long as that thing is on screen.

/** Height of the bar in pixels, which whatever sticks or scrolls under it has to leave free. */
export const BAR_HEIGHT = 50;

/** Style of the bar. It is one line that scrolls sideways, and it covers the padding of the card around it. */
export const VIEWER_STYLE = `
.tools{position:sticky;top:0;z-index:3;display:flex;gap:10px;align-items:center;height:${BAR_HEIGHT}px;margin:0 -20px 10px;padding:0 20px;overflow-x:auto;scrollbar-width:thin;white-space:nowrap;border-bottom:1px solid var(--line);background:var(--card)}
.tools>*{flex:none}
.tools>.end{margin-left:auto}
.tools~* :is(a,button,input,label,summary,[tabindex]){scroll-margin-top:${BAR_HEIGHT + 10}px}
@media (max-width:600px){.tools{gap:6px;margin-inline:-14px;padding-inline:14px}}
@media print{.tools{display:none}}
`;

/**
 * Renders something long in a card, with its controls in a bar that stays in view above it.
 *
 * @param {string} tools The controls, as HTML.
 * @param {string} content What they act on, as HTML.
 * @param {string} [attributes] More attributes, with a space before them.
 * @returns {string} HTML.
 */
export function renderViewer(tools, content, attributes = '') {
	return `<div class="viewer"${attributes}><div class="tools">${tools}</div>${content}</div>`;
}
