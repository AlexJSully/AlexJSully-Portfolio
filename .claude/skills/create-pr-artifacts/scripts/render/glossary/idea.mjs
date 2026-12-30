// Draws the idea behind a term, and lets a reader go through it in steps. Each step lights its part of the drawing.
import { MARKER } from '../../lib/core/text/markers.mjs';
import { renderDiagram } from '../diagram/diagram.mjs';
import { QUIET } from '../diagram/focus.mjs';
import { LEAST_TOUCH, MADE_UP, escapeHtml, handler, inlineCode, plural } from '../text/html.mjs';

/**
 * The drawing of an idea.
 *
 * @typedef {object} Idea
 * @property {string} title What it shows.
 * @property {Omit<import('../diagram/diagram.mjs').DiagramNode, 'kind'>[]} nodes Its boxes.
 * @property {import('../diagram/diagram.mjs').DiagramEdge[]} edges Its arrows.
 * @property {{ id: string, label: string }[]} [groups] The frames around boxes.
 * @property {{ text: string, boxes: string[] }[]} steps What happens, one after the other, and the boxes of each step in
 *     the order in which it goes through them.
 */

/** Style of the drawing in the glossary, and of its steps. */
export const IDEA_STYLE = `
.idea{container-type:inline-size;min-width:0}
.idea-parts{display:grid;grid-template-columns:minmax(0,1fr);gap:10px 18px;margin-top:10px}
.idea .viewer{min-width:0}
.idea .tools{position:static;height:auto;margin:0 0 8px;padding:0;border:0}
.idea .diagram{max-height:min(480px,56vh)}
.idea .drawing :is(.link,.box *,.words *){transition:fill .15s,stroke .15s}
.idea.stepping .drawing :is(.box,.link,.words):not(.lit){${QUIET}}
.idea .link.lit{stroke:var(--accent);stroke-width:3;stroke-dasharray:7 5}
.idea-moves{display:flex;gap:8px;align-items:center;margin-bottom:8px}
.idea-moves [aria-disabled=true]{color:var(--muted);border-style:dashed}
.idea-moves [role=status]{min-width:7ch;font-size:13px;font-weight:600;text-align:center;font-variant-numeric:tabular-nums}
.idea-steps{display:grid;gap:4px;margin:0;padding:0;list-style:none;counter-reset:step}
.idea-steps li{display:flex;align-items:start;counter-increment:step}
.idea-steps button{flex:1;display:flex;gap:10px;padding:6px 10px;border:1px solid transparent;border-radius:6px;background:none;color:var(--fg);font:inherit;text-align:start;cursor:pointer}
.idea-steps button::before{content:counter(step);flex:none;width:2ch;color:var(--muted);font-weight:600;font-variant-numeric:tabular-nums}
.idea-steps button:hover{border-color:var(--accent)}
.idea-steps button:active{background:var(--accent-bg)}
.idea-steps [aria-pressed=true]{border-color:var(--accent);background:var(--accent-bg)}
@container (min-width:640px){.idea-parts{grid-template-columns:minmax(0,1fr) 256px}}
@keyframes follow{to{stroke-dashoffset:-24}}
@media (prefers-reduced-motion:no-preference){.idea .link.lit{animation:follow .9s linear infinite}}
@media (pointer:coarse){.idea-steps button{min-height:${LEAST_TOUCH}px;align-items:center}}
`;

/** Returns a selector for what a step lights: its boxes, and the arrow from each of them to the next. */
function partsOf({ boxes }, { nodes, edges }) {
	const lit = boxes.map((id) => `.n${nodes.findIndex((node) => node.id === id)}`);
	const arrows = edges.flatMap(({ from, to }, index) =>
		boxes.some((id, place) => id === from && boxes[place + 1] === to) ? [`.e${index}`] : [],
	);

	return [...lit, ...arrows].join(',');
}

/** Runs in the page when a step, or the way to the one before or after it, is pressed: lights the parts of that step. */
function goToStep(event) {
	const button = event.target.closest('[data-parts],[data-by]');

	if (!button) {
		return;
	}

	const idea = event.currentTarget;
	const steps = [...idea.querySelectorAll('[data-parts]')];
	const now = steps.findIndex((step) => step.getAttribute('aria-pressed') === 'true');
	const wanted = button.dataset.by ? now + Number(button.dataset.by) : steps.indexOf(button);
	// A second press on the same step shows the whole drawing again.
	const next = wanted === now ? -1 : Math.min(steps.length - 1, Math.max(-1, wanted));
	const parts = steps[next]?.dataset.parts;
	const frame = idea.querySelector('.diagram');
	const [back, forward] = idea.querySelectorAll('[data-by]');

	back.setAttribute('aria-disabled', String(!parts));
	forward.setAttribute('aria-disabled', String(next === steps.length - 1));
	steps.forEach((step, index) => step.setAttribute('aria-pressed', String(index === next)));
	idea.classList.toggle('stepping', Boolean(parts));
	idea.querySelector('.idea-moves [role=status]').textContent = parts
		? `${next + 1} of ${steps.length}`
		: `${steps.length} steps`;

	for (const part of idea.querySelectorAll('.drawing :is(.box,.link,.words)')) {
		part.classList.toggle('lit', Boolean(parts) && part.matches(parts));
	}

	const lit = frame.querySelector('.lit');

	if (lit) {
		const place = lit.getBoundingClientRect();
		const view = frame.getBoundingClientRect();

		frame.scrollBy(
			place.left < view.left || place.right > view.right ? place.left - view.left - 20 : 0,
			place.top < view.top || place.bottom > view.bottom ? place.top - view.top - 20 : 0,
		);
	}
}

/** Renders one step as a button, with the numbers of its sources after it. */
function renderStep(step, idea) {
	const marks = [...step.text.matchAll(MARKER)].map(([mark]) => mark).join('');

	return `<li><button type="button" aria-pressed="false" data-parts="${partsOf(step, idea)}"><span>${inlineCode(step.text.replace(MARKER, ''))}</span></button>${inlineCode(marks)}</li>`;
}

/**
 * Renders the drawing of an idea with its steps.
 *
 * @param {Idea} idea The drawing.
 * @param {string} id Name of the drawing, unique on the page.
 * @returns {string} HTML.
 */
export function renderIdea(idea, id) {
	const { title, nodes, edges, groups, steps } = idea;
	const graph = { nodes: nodes.map((node) => ({ ...node, kind: 'context', mark: '' })), edges, groups };
	const chip = nodes.some(({ sample }) => sample) ? MADE_UP : '';
	const move = (by, text) =>
		`<button type="button" class="press" data-by="${by}" aria-disabled="${by < 0}">${text}</button>`;

	return `<div class="idea" onclick="${handler(goToStep)}"><h4>${escapeHtml(title)}${chip}</h4><p class="muted">A drawing of the idea, not of this project.</p><div class="idea-parts"><div class="idea-drawing">${renderDiagram(graph, { id, title, isNarrow: true })}</div><div><div class="idea-moves" role="group" aria-label="Steps">${move(-1, 'Back')}<span role="status">${plural(steps.length, 'step')}</span>${move(1, 'Next')}</div><ol class="idea-steps">${steps.map((step) => renderStep(step, idea)).join('')}</ol></div></div></div>`;
}
