// Prepares the commits for an artifact that can also be made without running their code.
import { CliError } from '../core/cli-error.mjs';
import { RUN } from '../core/text/markers.mjs';

/**
 * Prepares the commits, or says why their code does not run.
 *
 * @param {() => Promise<import('./live.mjs').Live>} getLive Prepares the commits.
 * @param {{ rest: unknown, missing: string }} form What the page says apart from the runs, and what is missing without them, as
 *     the start of a sentence.
 * @returns {Promise<{ live: import('./live.mjs').Live, reason?: undefined } | { live?: undefined, reason: string }>} The running
 *     application, or the reason.
 * @throws {CliError} When the code does not run and a sentence of the page rests on what it does.
 */
export async function runIfPossible(getLive, { rest, missing }) {
	try {
		return { live: await getLive() };
	} catch (error) {
		if (!(error instanceof CliError)) {
			throw error;
		}

		if (JSON.stringify(rest).includes(`[^${RUN}]`)) {
			throw new CliError(`a sentence names [^${RUN}], and ${missing}: ${error.message}`, error.exitCode);
		}

		return { reason: error.message };
	}
}
