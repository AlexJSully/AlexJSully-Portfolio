// Says in words what a step does, for the text of an artifact, which a reader follows without knowing selectors.
import { code } from '../core/text/code-span.mjs';

/** What the roles of a page are called. Any other role is its own name. */
const ROLES = { textbox: 'field', searchbox: 'search field', combobox: 'list', switch: 'switch', img: 'picture' };

/** Names what a selector finds as a person would, or shows the selector itself. */
function nameTarget({ selector, at }) {
	if (at || !selector) {
		return selector ?? '';
	}

	const last = selector.split(' >> ').findLast((part) => !/^(?:visible|nth)=/.test(part)) ?? selector;
	const role = /^role=([a-z]+)(?:\[name=(["'])(.+?)\2(?:\s*[is])?\])?$/i.exec(last);

	if (role) {
		const [, kind, , name] = role;
		const called = ROLES[kind] ?? kind;

		return name ? `the ${called} "${name}"` : `the ${called}`;
	}

	const text = /^text=(["']?)(.+)\1$/.exec(last);

	return text ? `"${text[2]}"` : code(last);
}

/** Says what a drag does: from one thing to others, onto an element, or over shares of its element. */
function sayDrag(step) {
	const { value, to } = step;
	const from = nameTarget(step);

	if (to) {
		return `Drag from ${from} to ${value.split(/\s*>\s*/).join(', then to ')}`;
	}

	if (!/%/.test(value)) {
		return `Drag ${from} onto ${nameTarget({ selector: value })}`;
	}

	const points = value.split(/\s*>\s*/);

	return `Drag ${from} ${points.length > 1 ? `from ${points[0]} ` : ''}to ${points.slice(points.length > 1 ? 1 : 0).join(', then to ')}`;
}

/** What each action is called. */
const SAY = {
	click: (step, isTouched) => `${isTouched ? 'Tap' : 'Click'} ${nameTarget(step)}`,
	doubleClick: (step, isTouched) => `${isTouched ? 'Tap' : 'Click'} ${nameTarget(step)} twice`,
	rightClick: (step) => `Right-click ${nameTarget(step)}`,
	hover: (step) => `Point at ${nameTarget(step)}`,
	hold: (step) => `Hold ${nameTarget(step)} for ${Number(step.value) / 1000} seconds`,
	focus: (step) => `Move the keyboard focus to ${nameTarget(step)}`,
	scrollTo: (step) => `Scroll to ${nameTarget(step)}`,
	waitFor: (step) => `Wait for ${nameTarget(step)}`,
	fill: (step) => `Type ${code(step.value)} into ${nameTarget(step)}`,
	type: ({ value }) => `Type ${code(value)}`,
	select: (step) => `Choose ${code(step.value)} in ${nameTarget(step)}`,
	press: (step) => `Press ${code(step.value)}${step.selector ? ` on ${nameTarget(step)}` : ''}`,
	drag: sayDrag,
	wait: ({ value }) => `Wait ${Number(value) / 1000} seconds`,
	store: ({ value }) => `Store a synthetic value for ${code(value.split('=')[0])}, and load the page again`,
};

/**
 * Joins steps in a row that only wait, because a reader waits once.
 *
 * @param {import('./capture.mjs').Step[]} steps The steps.
 * @returns {import('./capture.mjs').Step[]} The steps, with one wait in the place of several.
 */
export function joinWaits(steps) {
	const joined = [];

	for (const step of steps) {
		const last = joined.at(-1);

		if (step.action === 'wait' && last?.action === 'wait' && last.on === step.on) {
			joined[joined.length - 1] = { ...last, value: String(Number(last.value) + Number(step.value)) };
		} else {
			joined.push(step);
		}
	}

	return joined;
}

/** What is said of a step that only one size of a page needs. */
const ONLY = { mobile: ' (phone only)', desktop: ' (desktop only)' };

/**
 * Says what a step does.
 *
 * @param {import('./capture.mjs').Step} step The step.
 * @param {boolean} [isTouched] Whether the page is on a phone.
 * @returns {string} For example `Drag from the orange depot to the home`.
 */
export const sayStep = (step, isTouched = false) => `${SAY[step.action](step, isTouched)}${ONLY[step.on] ?? ''}`;
