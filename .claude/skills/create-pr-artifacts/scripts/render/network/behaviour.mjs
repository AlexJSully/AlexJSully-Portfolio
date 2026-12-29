// Names the calls that do something specific: a retry, a repeat, or a turn to another service. Any other call has no name.
import { escapeHtml } from '../html.mjs';
import { formatMs } from '../performance/figures.mjs';

/** What each behaviour means, in the order of the legend. */
const MEANS = {
	Retry: 'the same call again, after a failure',
	Repeat: 'the same call again, without a failure',
	'Other service': 'the first call to a service, right after a call to another one failed and was not retried',
};

/** Says how long the caller paused before retries, which can differ between those that share a row. */
function sayPause(calls) {
	const pauses = calls.map(({ waitedMs }) => waitedMs);
	const [least, most] = [Math.min(...pauses), Math.max(...pauses)].map((ms) => (ms > 0 ? formatMs(ms) : 'none'));

	if (most === 'none') {
		return 'without a pause';
	}

	return least === most ? `after a pause of ${most}` : `after a pause of ${most} at most`;
}

/**
 * Names what a call does.
 *
 * @param {import('../../lib/runs/read-calls.mjs').ReadCall} call The call.
 * @returns {{ kind: keyof typeof MEANS, label: string } | null} The behaviour and what its chip says, or `null` for a call
 *     that does nothing specific.
 */
export function nameBehaviour({ retry, isAgain, leaves }) {
	if (retry > 0) {
		return { kind: 'Retry', label: `Retry ${retry}` };
	}

	if (isAgain) {
		return { kind: 'Repeat', label: 'Repeat' };
	}

	return leaves ? { kind: 'Other service', label: 'Other service' } : null;
}

/**
 * Renders the chip of calls that share a row and do the same, with what more there is to say.
 *
 * @param {import('../../lib/runs/read-calls.mjs').ReadCall[]} calls The calls.
 * @returns {string} HTML, or an empty string for calls that do nothing specific.
 */
export function renderBehaviour(calls) {
	const behaviour = nameBehaviour(calls[0]);

	if (!behaviour) {
		return '';
	}

	const more = {
		Retry: () => sayPause(calls),
		Repeat: () => '',
		'Other service': () => `after ${calls[0].leaves} failed`,
	}[behaviour.kind]();
	const tone = behaviour.kind === 'Other service' ? 'blue' : 'amber';

	return `<span class="did"><span class="chip chip--${tone}">${behaviour.label}</span>${more ? ` ${escapeHtml(more)}` : ''}</span>`;
}

/**
 * Explains the chips that some calls have.
 *
 * @param {import('../../lib/runs/read-calls.mjs').ReadCall[]} calls The calls.
 * @returns {string[]} One sentence for each kind of chip.
 */
export function explainBehaviours(calls) {
	const kinds = new Set(calls.map((call) => nameBehaviour(call)?.kind));

	return Object.entries(MEANS).flatMap(([kind, means]) => (kinds.has(kind) ? [`${kind}: ${means}.`] : []));
}
