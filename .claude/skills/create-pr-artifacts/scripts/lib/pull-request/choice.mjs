// Reads which artifacts the user asked for and which they ruled out. The pull request decides about the others.
import { CliError, EXIT } from '../core/cli-error.mjs';
import { ARTIFACTS } from './validate-data.mjs';

/**
 * What the user said about the artifacts, by name.
 *
 * @typedef {{ asked: string[], ruledOut: string[] }} Choice
 */

/** Reads a comma-separated list of artifacts. */
function readNames(option, list = '') {
	const names = list
		.split(',')
		.map((name) => name.trim())
		.filter(Boolean);
	const unknown = names.filter((name) => !ARTIFACTS.includes(name));

	if (unknown.length > 0) {
		throw new CliError(
			`--${option} does not know ${unknown.join(', ')}. The artifacts are ${ARTIFACTS.join(', ')}.`,
			EXIT.usage,
		);
	}

	return names;
}

/**
 * Reads the user's choice from the options of `collect`.
 *
 * @param {{ with?: string, without?: string, only?: string }} options Lists of artifact names, joined by commas.
 * @returns {Choice} The names.
 * @throws {CliError} When a name is unknown, or when the lists contradict each other.
 */
export function readChoice(options) {
	const asked = readNames('with', options.with);
	const ruledOut = readNames('without', options.without);
	const only = readNames('only', options.only);
	const both = asked.filter((name) => ruledOut.includes(name));

	if (both.length > 0) {
		throw new CliError(`${both.join(', ')} is in both --with and --without.`, EXIT.usage);
	}

	if (only.length > 0 && asked.length + ruledOut.length > 0) {
		throw new CliError(
			'--only rules out every other artifact, so it goes without --with and --without.',
			EXIT.usage,
		);
	}

	return only.length > 0
		? { asked: only, ruledOut: ARTIFACTS.filter((name) => !only.includes(name)) }
		: { asked, ruledOut };
}
