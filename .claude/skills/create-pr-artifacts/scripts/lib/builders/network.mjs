// Builds the comparison of the network calls that both commits make in the same situations.
import { renderNetwork } from '../../render/network/network.mjs';
import { describeCalls } from '../../render/network/say-calls.mjs';
import { CliError } from '../core/cli-error.mjs';
import { compareRuns } from '../runs/compare-runs.mjs';
import { runCase } from '../runs/run-case.mjs';

/** What differs without any call that does. */
const NOT_OF_CALLS = ['outcome', 'bytesReceived', 'spanMs'];

/**
 * Plays each situation on both commits, and draws the calls. A situation in which both make the same calls is left out,
 * unless it is there to show just that.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ summary: string, files?: { path: string, text: string }[], services?: import('../runs/stand-in.mjs').Service[], cases: (import('../runs/run-case.mjs').Case & { covers?: string[], control?: string })[] }} data
 *     What to say, the files that both commits got, the services that stand-ins play, and the situations.
 * @returns {Promise<{ html: string, summary: string, covers: string[] }>} The page, what it comes to, and the behaviours that
 *     it shows.
 */
export async function buildNetwork(live, { summary, files = [], services = [], cases }) {
	const shown = [];
	const notes = [];

	for (const item of cases) {
		const compared = compareRuns(await runCase(live, item, services));
		const isTelling = compared.differences.some((name) => !NOT_OF_CALLS.includes(name));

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

		shown.push({ ...item, ...compared });
	}

	const covers = shown.flatMap((item) => item.covers ?? []);

	if (covers.length === 0) {
		throw new CliError(notes.join('; '));
	}

	return {
		html: renderNetwork(live.run, { summary, files, services, cases: shown }),
		summary: [...shown.map((item) => `"${item.title}": ${describeCalls(item)}`), ...notes].join('; '),
		covers: [...new Set(covers)],
	};
}
