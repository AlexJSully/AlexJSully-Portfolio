// Makes every tag of a page. A caller names the group of the tag, and the group alone decides its colour and its sign, so
// that no two groups look the same.

/**
 * What a tag can say.
 *
 * - `made`: that data is synthetic, code is an example, or a time is simulated.
 * - `better` and `worse`: how a result compares.
 * - `new`, `changed` and `removed`: what the pull request did to something.
 * - `behaviour`: what a program did, such as asking again.
 * - `attention`: what a reader has to know before the rest.
 * - `fact`: a count or a name.
 *
 * @typedef {'made' | 'better' | 'worse' | 'new' | 'changed' | 'removed' | 'behaviour' | 'attention' | 'fact'} Group
 */

/** The sign of each group, which tells it apart without its colour. */
const SIGNS = {
	made: '✎',
	better: '✓',
	worse: '✗',
	new: '+',
	changed: '~',
	removed: '−',
	behaviour: '↻',
	attention: '⚠',
	fact: '',
};

/** The groups that have a colour on a light background of the same colour. */
export const TINTED = ['made', 'better', 'worse', 'new', 'changed', 'removed', 'behaviour'];

/** All groups. */
export const GROUPS = Object.keys(SIGNS);

/** Style of the tags. None of them looks like a control, because none can be selected. */
export const CHIP_STYLE = `
.chip{display:inline-flex;align-items:center;gap:5px;max-width:100%;border:1px solid transparent;border-radius:999px;padding:1px 9px;font-size:13px;font-weight:600;line-height:1.5;cursor:default}
.chip .sign{flex:none;font-family:system-ui,sans-serif}
${TINTED.map((group) => `.chip--${group}{color:var(--${group});background:var(--${group}-bg)}`).join('\n')}
.chip--made{border:1px dashed var(--made)}
.chip--attention{color:var(--on-attention);background:var(--attention);border-color:var(--on-attention)}
.chip--fact{padding-inline:0;color:var(--muted);border-radius:0}
@media (forced-colors:active){.chip:not(.chip--fact){border-color:CanvasText}}
`;

/**
 * Renders a tag.
 *
 * @param {Group} group What it says.
 * @param {string} html Its text, as HTML.
 * @param {string} [sign] Its sign, where the group has several, such as `▲`.
 * @returns {string} HTML.
 * @throws {TypeError} For a group that does not exist.
 */
export function renderChip(group, html, sign = SIGNS[group]) {
	if (!Object.hasOwn(SIGNS, group)) {
		throw new TypeError(`There is no group of tags called ${group}.`);
	}

	return `<span class="chip chip--${group}">${sign ? `<span class="sign" aria-hidden="true">${sign}</span>` : ''}${html}</span>`;
}
