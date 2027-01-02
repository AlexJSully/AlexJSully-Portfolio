// Says how to correct a statement that an audit found wrong, so that a single sentence never costs the artifact it is on.

/** In which round of being found wrong a statement is cut down in place of being worded again. */
const CUT_AT = 2;

/** What to do with each kind of statement, by its path. The first that matches counts. */
const CUTS = [
	[
		/^architecture\.(?:data\.)?(?:before|after)$|^code-tour\.flow$/,
		'take the box, the arrow or the words that the answer names out of this diagram, and keep the rest',
	],
	[/^architecture\.data\.records/, 'take out the field that the answer names, or this record'],
	[/^architecture\.data\.recorded\.stages/, 'leave out its `note`, or name the lines that give this result'],
	[/^architecture\.data\.recorded\.command$/, 'let the program print only what the functions of the project return'],
	[/^terms\[\d+\]/, 'take this term out of `terms`'],
	[/^scene\./, 'say only what the values of `scene` hold'],
	[/\.note$|\.detail$|\.why$/, 'cut it down to what its evidence shows'],
];

/** What to do with every other statement. */
const CUT =
	'keep only the words that its evidence shows. When none are left, take the entry out of its list, or say in one short sentence what the code of its source does';

/**
 * Says how to correct a statement.
 *
 * @param {string} path Its path in the data.
 * @param {number} rounds In how many audits a statement at this path was found wrong.
 * @returns {string | null} What to do from the second time on, or `null` when it can still be worded again.
 */
export function describeCut(path, rounds) {
	if (rounds < CUT_AT) {
		return null;
	}

	const [, cut] = CUTS.find(([pattern]) => pattern.test(path)) ?? [null, CUT];

	return `Found wrong in ${rounds} rounds, so do not word it again: ${cut}.`;
}

/**
 * Counts the rounds in which each path held a statement that was found wrong.
 *
 * @param {Record<string, number>} [before] The rounds so far.
 * @param {string[]} paths The paths that this round found wrong.
 * @returns {Record<string, number>} The rounds now.
 */
export const countRounds = (before = {}, paths) => ({
	...before,
	...Object.fromEntries([...new Set(paths)].map((path) => [path, (before[path] ?? 0) + 1])),
});
