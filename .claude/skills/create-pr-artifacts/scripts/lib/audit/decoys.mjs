// Puts a few sentences beside code that is about something else, so that an audit which approves everything gives itself
// away. The same statements always get the same ones, until an audit has to be done again.
import { numberedLines } from '../pull-request/proofs/locate.mjs';
import { sumOf } from '../records/record.mjs';

/** How many statements there are for each decoy, and the fewest and the most decoys. */
const PER_DECOY = 8;
const LEAST = 2;
const MOST = 6;

/** The largest share of the words of a statement that evidence about something else may hold. */
const MAX_SHARED = 0.25;

/** The most pieces of evidence that a decoy has, and the lines of one from another file of the project. */
const MAX_EVIDENCE = 2;
const SAMPLE_LINES = 8;

/** How many other files of the project are tried for one decoy. */
const MAX_TRIES = 25;

/** Files that hold no code. A text in words is among them, because it can prove a statement that uses other words. */
const NOT_CODE = /\.(?:lock|svg|snap|map|csv|min\.\w+|mdx?|markdown|txt|rst|adoc)$|lock\.(?:json|yaml)$/i;

const WORD = /[\p{L}\p{N}]{4,}/gu;

/** Returns the words of a text, with the parts of names such as `readLine` on their own. */
const wordsOf = (text) =>
	new Set(
		text
			.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
			.toLowerCase()
			.match(WORD) ?? [],
	);

/** Returns the share of the words of a statement that evidence holds. */
function sharedWords(statement, evidence) {
	const own = wordsOf(statement);
	const others = wordsOf(evidence.map(({ name, text }) => `${name} ${text}`).join(' '));

	return own.size === 0 ? 1 : [...own].filter((word) => others.has(word)).length / own.size;
}

/** Picks a number below another one, which looks like chance and is the same every time. */
const pick = (seed, below) => Number.parseInt(sumOf(seed).slice(0, 8), 16) % below;

/** Sorts things in an order that looks like chance and is the same every time. */
const shuffled = (items, seed, nameOf) =>
	items
		.map((item) => ({ item, place: sumOf(`${seed} ${nameOf(item)}`) }))
		.toSorted((one, other) => (one.place < other.place ? -1 : 1))
		.map(({ item }) => item);

/** Returns the evidence of a statement that is code of the project, and not what somebody wrote about it. */
const codeOf = ({ files = [], evidence }) =>
	evidence.filter(({ name }) => files.some((file) => !NOT_CODE.test(file) && name.startsWith(`${file},`)));

/**
 * Returns the code beside the statement that is least about the same thing, or `null` when all are or when another decoy
 * has it, since evidence that several statements share gives them away.
 */
function fromOthers({ id, text, files = [] }, statements, taken) {
	const [best] = statements
		.filter(
			(other) =>
				other.id !== id &&
				!other.isCompound &&
				!other.recorded &&
				codeOf(other).length > 0 &&
				!other.files.some((file) => files.includes(file)) &&
				!other.evidence.some(({ name }) => taken.has(name)),
		)
		.map((other) => codeOf(other).slice(0, MAX_EVIDENCE))
		.map((evidence) => ({ evidence, shared: sharedWords(text, evidence) }))
		.toSorted((one, other) => one.shared - other.shared);

	return best && best.shared <= MAX_SHARED ? best.evidence : null;
}

/**
 * Returns lines of a file of the project that no statement is about, or `null` when none was found. Ones that another decoy
 * has are taken only in a project without others.
 */
async function fromProject({ text }, statements, taken, commits, seed) {
	const named = new Set(statements.flatMap(({ files = [] }) => files));
	const paths = (await commits.list('head')).filter((path) => !named.has(path) && !NOT_CODE.test(path));

	let shared = null;

	for (const path of shuffled(paths, seed, String).slice(0, MAX_TRIES)) {
		const content = (await commits.getFile('head', path)) ?? '';
		const length = content.split('\n').length;

		if (length <= SAMPLE_LINES || content.includes('\0')) {
			continue;
		}

		const first = Math.floor((length - SAMPLE_LINES) / 2) + 1;
		const last = first + SAMPLE_LINES - 1;
		const evidence = [
			{
				name: `${path}, lines ${first} to ${last}, after the change`,
				text: numberedLines(content, [first, last], 0),
			},
		];

		if (sharedWords(text, evidence) > MAX_SHARED) {
			continue;
		}

		if (!taken.has(evidence[0].name)) {
			return evidence;
		}

		shared ??= evidence;
	}

	return shared;
}

/**
 * Returns what the data says of the change apart from any page, as whole sentences. A decoy made of it repeats no
 * statement, so that nothing but its evidence gives it away.
 */
const saidOfChange = (behaviours) =>
	behaviours.flatMap(({ situation, before, after, files }) =>
		[before, after].map((text) => ({ about: situation, text: text.replace(/[^.!?]$/, '$&.'), files })),
	);

/**
 * Makes the decoys for an audit.
 *
 * @param {import('./statements.mjs').Statement[]} waiting The statements that the audit is about.
 * @param {import('./statements.mjs').Statement[]} statements All statements of the run.
 * @param {number} attempt How many audits had to be done again.
 * @param {import('../project/commits.mjs').Commits} commits The two commits.
 * @param {{ situation: string, before: string, after: string, files: string[] }[]} [behaviours] What the change does.
 * @returns {Promise<import('./statements.mjs').Statement[]>} Sentences about the change, or copies of statements when these
 *     do not suffice, each with evidence that is not its own. There are fewer, or none, when the project has nothing that
 *     is about something else.
 */
export async function makeDecoys(waiting, statements, attempt, commits, behaviours = []) {
	const seed = `${attempt} ${waiting.map(({ id }) => id).join(' ')}`;
	const count = Math.min(waiting.length, Math.max(LEAST, Math.min(MOST, Math.ceil(waiting.length / PER_DECOY))));
	const known = new Set(statements.map(({ text }) => text));
	const said = saidOfChange(behaviours)
		.filter(({ text }) => !known.has(text))
		.map((item) => ({ ...item, id: sumOf(item.text) }))
		.map((item) => ({ ...item, path: waiting[pick(`page ${seed} ${item.id}`, waiting.length)]?.path }));
	const candidates = [said, waiting.filter(({ isCompound }) => !isCompound)].flatMap((items) =>
		shuffled(items, seed, ({ id }) => id),
	);
	const decoys = [];
	const taken = new Set();

	for (const statement of candidates) {
		if (decoys.length >= count) {
			break;
		}

		const evidence =
			fromOthers(statement, statements, taken) ??
			(await fromProject(statement, statements, taken, commits, `${seed} ${statement.id}`));

		if (evidence) {
			decoys.push({ ...statement, evidence });
			evidence.forEach(({ name }) => taken.add(name));
		}
	}

	return decoys;
}

/**
 * Puts each decoy at a place among the statements that nothing but the sum of the audit decides.
 *
 * @param {import('./statements.mjs').Statement[]} waiting The statements.
 * @param {import('./statements.mjs').Statement[]} decoys The decoys.
 * @param {number} attempt How many audits had to be done again.
 * @returns {{ statement: import('./statements.mjs').Statement, isDecoy: boolean }[]} All of them, those of one page together.
 */
export function mixIn(waiting, decoys, attempt) {
	const pageOf = ({ path }) => path.split(/[.[]/)[0];
	const pages = [...new Set(waiting.map(pageOf))];
	const seed = `${attempt} ${waiting.map(({ id }) => id).join(' ')}`;

	return pages.flatMap((page) => {
		const own = waiting.filter((statement) => pageOf(statement) === page);
		const added = decoys.filter((statement) => pageOf(statement) === page);
		const mixed = own.map((statement) => ({ statement, isDecoy: false }));

		added.forEach((statement) => {
			const place = pick(`place ${seed} ${statement.id}`, mixed.length + 1);

			mixed.splice(place, 0, { statement, isDecoy: true });
		});

		return mixed;
	});
}
