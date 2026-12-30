// Records the network calls that both commits make in the same situations, and draws them beside each other.
import { renderNetwork } from '../../render/network/network.mjs';
import { describeCalls } from '../../render/network/say-calls.mjs';
import { CliError } from '../core/cli-error.mjs';
import { compareRuns } from '../runs/compare-runs.mjs';
import { runCase, toRecord } from '../runs/run-case.mjs';
import { requireTaken } from '../runs/stand-in.mjs';

/**
 * Plays each situation on both commits. One in which both make the same calls is left out, unless it is there to show just
 * that.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ services?: import('../runs/stand-in.mjs').Service[], cases: (import('../runs/run-case.mjs').Case & { covers?: string[], control?: string })[] }} form
 *     The filled-in form.
 * @returns {Promise<{ measured: { cases: ({ index: number, title: string } & ReturnType<typeof compareRuns>)[] }, summary: string, covers: string[] }>}
 *     The situations that are shown, by their place in the form, what they come to, and the behaviours that they show.
 * @throws {CliError} When a situation makes no call, when none covers a behaviour with other calls, or when no call got one of
 *     the answers.
 */
export async function measureNetwork(live, { services = [], cases }) {
	const shown = [];
	const notes = [];
	const taken = new Set();

	for (const [index, item] of cases.entries()) {
		const compared = compareRuns(await runCase(live, item, services, [], taken));
		const isTelling = compared.differences.some((name) => name !== 'outcome');

		if (compared.base.calls.length + compared.head.calls.length === 0) {
			throw new CliError(
				`"${item.title}" made no call that a stand-in or the page could see. Check that the project takes the address of the service from \`env\`, and that the situation reaches the changed code. It printed on head:\n${compared.head.outcome.text.slice(0, 600)}`,
			);
		}

		if (item.control && isTelling) {
			notes.push(`"${item.title}" is a \`control\`, and its calls differ: check whether that is meant`);
		}

		if (!item.control && !isTelling) {
			notes.push(`left out "${item.title}": both commits make the same calls`);
			continue;
		}

		shown.push({ index, title: item.title, ...toRecord(compared) });
	}

	const covers = shown.flatMap(({ index }) => cases[index].covers ?? []);

	if (covers.length === 0) {
		throw new CliError(notes.join('; '));
	}

	requireTaken([...services, ...cases], taken);

	return {
		measured: { cases: shown },
		summary: [...shown.map((item) => `"${item.title}": ${describeCalls(item)}`), ...notes].join('; '),
		covers: [...new Set(covers)],
	};
}

/**
 * Draws the calls.
 *
 * @param {Record<string, any>} pr What the page needs to know about the pull request.
 * @param {Record<string, any>} form The filled-in form.
 * @param {Awaited<ReturnType<typeof measureNetwork>>['measured']} measured What the record kept.
 * @returns {string} HTML.
 */
export function drawNetwork(pr, { summary, files = [], services = [], cases }, measured) {
	const shown = measured.cases.map(({ index, ...compared }) => ({ ...cases[index], ...compared }));

	return renderNetwork(pr, { summary, files, services, cases: shown });
}
