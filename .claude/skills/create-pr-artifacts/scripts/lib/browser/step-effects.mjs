// Tells whether a step of a demo does something else on one commit than on the other, whatever the pages look like.

/** The states of a control that a step can change, as an ARIA snapshot writes them. */
const STATE = /\[(?:checked|disabled|expanded|pressed|selected)(?:=\w+)?\]/g;

/** What an ARIA snapshot writes that a restyle can change alone: a role, another attribute, or an address. */
const MARKUP = /^\s*- (?:\/.*|'?[\w-]+)|\[[\w-]+(?:=[^\]]*)?\]/g;

/**
 * What a page says at one moment.
 *
 * @typedef {{ words: Set<string>, states: Record<string, number> }} Reading
 */

/**
 * What a step did on each page that played it, by player. The second player of a commit has `Again` after its name.
 *
 * @typedef {Record<string, { before: Reading, after: Reading }>} Effects
 */

/**
 * Reads the words on a page and counts the states of its controls.
 *
 * @param {string} snapshot The page's ARIA snapshot.
 * @returns {Reading} The reading.
 */
export function readSnapshot(snapshot) {
	const states = {};

	for (const [state] of snapshot.matchAll(STATE)) {
		states[state] = (states[state] ?? 0) + 1;
	}

	const lines = snapshot.split('\n').map((line) => line.replace(MARKUP, ' '));

	return { words: new Set(lines.join(' ').match(/[^\s"':,]+/g) ?? []), states };
}

/** Returns the words that the step added on every one of some pages. */
function addedBy(plays) {
	const [first] = plays;

	return [...first.after.words].filter((word) =>
		plays.every(({ before, after }) => after.words.has(word) && !before.words.has(word)),
	);
}

/** Whether the step added a word on one commit alone. A word that differs between two plays of a commit does not count. */
function addsAlone(plays, others) {
	return addedBy(plays).some((word) =>
		others.every(({ before, after }) => before.words.has(word) || !after.words.has(word)),
	);
}

/** Whether the step took away a word on one commit that it left on the other. */
function removesAlone(plays, others) {
	const isLeft = (word) => others.every(({ before, after }) => before.words.has(word) && after.words.has(word));

	return [...plays[0].before.words].some(
		(word) => plays.every(({ before, after }) => before.words.has(word) && !after.words.has(word)) && isLeft(word),
	);
}

/** Whether the step changed the states of controls in another way on one commit, in every play of both. */
function switchesAlone(plays, others) {
	const names = new Set(
		[...plays, ...others].flatMap(({ before, after }) =>
			[before, after].flatMap(({ states }) => Object.keys(states)),
		),
	);
	const changeOf =
		(state) =>
		({ before, after }) =>
			(after.states[state] ?? 0) - (before.states[state] ?? 0);

	return [...names].some((state) => {
		const [mine, theirs] = [plays, others].map((pages) => new Set(pages.map(changeOf(state))));

		return mine.size === 1 && theirs.size === 1 && [...mine][0] !== [...theirs][0];
	});
}

/**
 * Whether a step does something else on head than on base: it adds words on one of them alone, takes away words that stay
 * on the other, or switches controls differently. What it changes without words or states, such as a drawing, is not seen.
 *
 * @param {Effects} effects What the step did on each page.
 * @returns {boolean} Whether it does.
 */
export function actsDifferently({ base, baseAgain = base, head, headAgain = head }) {
	const [before, after] = [
		[base, baseAgain],
		[head, headAgain],
	];

	return (
		addsAlone(after, before) ||
		addsAlone(before, after) ||
		removesAlone(after, before) ||
		removesAlone(before, after) ||
		switchesAlone(after, before)
	);
}
