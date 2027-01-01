// The form of the code tour, and its checks.
import { describeMissing } from '../code-names.mjs';
import { MAX_EXCERPT_LINES } from '../excerpts.mjs';
import { checkCovers } from './change.mjs';
import { Checker, checkPlace } from './checker.mjs';
import { EXAMPLE_GRAPH, GRAPH_RULE, checkGraph } from './graph.mjs';

/** The most stops of a tour, and the most risks it names. */
const MAX_STOPS = 10;
const MAX_RISKS = 5;

/** Checks that the lines of a stop hold the code that its title names. */
async function checkTitle(check, { title, file, lines }, side, path, { getFile }) {
	const missing = describeMissing(title, { file, lines, content: await getFile(side, file) });

	if (missing) {
		check.add(`${path}.title`, missing);
	}
}

/** Returns the place that a stop shows. */
const placeOf = ({ file, side = 'head', lines }) => ({ file, side, lines });

/** Checks one stop's texts, and its lines against the commit they are from. Returns what it found. */
async function checkStop(stop, path, context, known) {
	const check = new Checker(known);

	check.keys(stop, path, ['title', 'file', 'side', 'lines', 'note']);
	check.prose(stop.title, `${path}.title`, 100);
	check.statement(stop.note, `${path}.note`, 600, { beside: [placeOf(stop)], about: stop.title });

	if (stop.side !== undefined && !['base', 'head'].includes(stop.side)) {
		check.add(`${path}.side`, 'must be head, or base for removed code');

		return check;
	}

	await checkPlace(
		check,
		{ ...stop, side: stop.side ?? 'head' },
		{ file: `${path}.file`, lines: `${path}.lines`, removed: 'add "side": "base" for removed code' },
		context,
	);

	if (check.problems.length === 0) {
		await checkTitle(check, stop, stop.side ?? 'head', path, context);
	}

	return check;
}

/** What to fill in, what the form does not show, and how it is checked. */
export const codeTour = {
	form: {
		summary: '',
		verify: [{ covers: [''], title: '', detail: '', stops: [1] }],
		flow: { title: '', ...EXAMPLE_GRAPH },
		stops: [{ title: '', file: '', lines: [1, 20], note: '' }],
	},
	rules: [
		`Code tour: \`stops\` lead through the change in the order that explains it best, not in file order. There are up to ${MAX_STOPS}, each with up to ${MAX_EXCERPT_LINES} lines of the head commit, or of the base commit with "side":"base" for removed code. A \`note\` says in up to 600 characters why the lines are as they are, and every code name in it stands in them, or in a source that the sentence names.`,
		`\`verify\` holds 1 to ${MAX_RISKS} risks that a reviewer has to check. Each \`covers\` the behaviours that it could break, names the \`stops\` that show it by their number, and has up to 400 characters in its detail.`,
		`\`flow\` is how a request or an action moves through the change, or null where nothing moves. A part or an arrow that \`flow\` and \`architecture\` both show has the same label in both.`,
		GRAPH_RULE,
	],
	/** Returns the behaviours it shows. */
	covers: ({ verify }) => verify.flatMap(({ covers }) => covers),
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		check.keys(data, path, ['summary', 'verify', 'flow', 'stops']);
		check.statement(data.summary, `${path}.summary`, 500);

		const stops = check.list(data.stops, `${path}.stops`, 1, MAX_STOPS);

		const found = await Promise.all(
			stops.map((stop, index) => checkStop(stop, `${path}.stops[${index}]`, context, check.known)),
		);

		found.forEach((each) => check.merge(each));
		check.list(data.verify, `${path}.verify`, 1, MAX_RISKS).forEach((item, index) => {
			const at = `${path}.verify[${index}]`;

			check.keys(item, at, ['covers', 'title', 'detail', 'stops']);
			checkCovers(check, item.covers, `${at}.covers`, context);
			check.prose(item.title, `${at}.title`, 90);

			const numbers = check.list(item.stops, `${at}.stops`, 1, MAX_STOPS);

			check.statement(item.detail, `${at}.detail`, 400, {
				beside: numbers.map((number) => placeOf(stops[number - 1] ?? {})),
				about: item.title,
			});

			for (const number of numbers) {
				if (!Number.isInteger(number) || number < 1 || number > stops.length) {
					check.add(`${at}.stops`, `${JSON.stringify(number)} is not a stop; the first stop is 1`);
				}
			}
		});

		if (data.flow) {
			check.prose(data.flow.title, `${path}.flow.title`, 90);
			checkGraph(check, data.flow, `${path}.flow`);
		}
	},
};
