// The part of the contract that says how to record what the code of a caller gives on both commits, and its checks.
import { holdsName } from '../code-names.mjs';
import { listOf } from './checker.mjs';
import { checkPlay } from './situation.mjs';

/** The most characters of the reason for not running the code. */
const MAX_REASON = 160;

/** How the code of a caller can be played. */
const WAYS = ['command', 'requests'];

/** A blank outcome of code that has to change. */
export const BLANK_OUTCOME = {
	unchanged: { command: 'node demo/unchanged.mjs' },
	edited: { command: 'node demo/edited.mjs' },
};

/** Returns the text of what a run does: its command or requests, with the files that the command names, or else all of them. */
function textOf({ command, requests }, files) {
	const named = files.filter(({ path }) => path && command?.includes?.(path));

	return [command ?? JSON.stringify(requests), ...(named.length > 0 ? named : files).map(({ text }) => text)].join(
		'\n',
	);
}

/** Checks how one version of the code of a caller is played, and that it holds what the entry is about. */
function checkVersion(check, item, path, { files, services, name, message }) {
	const earlier = check.problems.length;

	check.keys(item, path, [...WAYS, 'answers']);

	if (item.command !== undefined && typeof item.command !== 'string') {
		check.add(`${path}.command`, 'must be one command, because the code of a caller is the same on both commits');
	} else {
		checkPlay(check, item, path, { services, ways: WAYS });
	}

	if (check.problems.length === earlier && name && !holdsName(textOf(item, files), name)) {
		check.add(path, message);
	}
}

/**
 * Checks how to record what the code of a caller gives.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {Record<string, any>} entry The entry of the contract.
 * @param {string} path The path of its outcome in the data.
 * @param {{ files?: unknown, services?: unknown }} form The files and the services of the contract.
 */
export function checkOutcome(check, { notice, find, use, outcome }, path, { files, services }) {
	if (!outcome) {
		check.add(
			path,
			'is missing: give the code of a caller as `unchanged`, and as `edited` where it has to change, or {"notRun":"the reason"} when nothing can run it',
		);

		return;
	}

	if (outcome.notRun !== undefined) {
		check.keys(outcome, path, ['notRun']);
		check.words(outcome.notRun, `${path}.notRun`, MAX_REASON);

		return;
	}

	const { unchanged, edited } = outcome;
	const given = { files: listOf(files), services };

	check.keys(outcome, path, Object.keys(BLANK_OUTCOME));

	if (unchanged) {
		checkVersion(check, unchanged, `${path}.unchanged`, {
			...given,
			name: find,
			message: `does not hold "${find}", which is what this entry is about; let it do what \`calls.before\` does`,
		});
	} else {
		check.add(`${path}.unchanged`, 'is missing: play the code that a caller has today');
	}

	if (notice === 'result') {
		if (edited) {
			check.add(`${path}.edited`, 'is for code that has to change; leave it out when only the result differs');
		}
	} else if (edited) {
		checkVersion(check, edited, `${path}.edited`, {
			...given,
			name: use,
			message: `does not hold "${use}", which is what goes in its place; let it do what \`calls.after\` does`,
		});
	} else {
		check.add(`${path}.edited`, 'is missing: play the same code after the edit');
	}
}
