// The form of the code tour, and its checks.
import { MAX_EXCERPT_LINES } from '../excerpts.mjs';
import { checkCovers } from './change.mjs';
import { checkPlace } from './checker.mjs';
import { EXAMPLE_GRAPH, GRAPH_RULE, checkGraph } from './graph.mjs';

/** The most stops of a tour, and the most risks it names. */
const MAX_STOPS = 10;
const MAX_RISKS = 5;

/** Checks one stop's texts, and its lines against the commit they are from. */
async function checkStop(check, stop, path, context) {
	check.keys(stop, path, ['title', 'file', 'side', 'lines', 'note']);
	check.text(stop.title, `${path}.title`, 100);
	check.text(stop.note, `${path}.note`, 600);

	if (stop.side !== undefined && !['base', 'head'].includes(stop.side)) {
		check.add(`${path}.side`, 'must be head, or base for removed code');

		return;
	}

	await checkPlace(
		check,
		{ ...stop, side: stop.side ?? 'head' },
		{ file: `${path}.file`, lines: `${path}.lines`, removed: 'add "side": "base" for removed code' },
		context,
	);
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
		`Code tour: up to ${MAX_STOPS} stops of ${MAX_EXCERPT_LINES} lines each, with 600 characters in a note, and 1 to ${MAX_RISKS} risks in \`verify\`, with 400 characters in a detail. Each risk \`covers\` the behaviours that it could break. Add "side":"base" to a stop for removed code.`,
		GRAPH_RULE,
	],
	/** Returns the behaviours it shows. */
	covers: ({ verify }) => verify.flatMap(({ covers }) => covers),
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		check.keys(data, path, ['summary', 'verify', 'flow', 'stops']);
		check.text(data.summary, `${path}.summary`, 500);

		const stops = check.list(data.stops, `${path}.stops`, 1, MAX_STOPS);

		await Promise.all(stops.map((stop, index) => checkStop(check, stop, `${path}.stops[${index}]`, context)));
		check.list(data.verify, `${path}.verify`, 1, MAX_RISKS).forEach((item, index) => {
			const at = `${path}.verify[${index}]`;

			check.keys(item, at, ['covers', 'title', 'detail', 'stops']);
			checkCovers(check, item.covers, `${at}.covers`, context);
			check.text(item.title, `${at}.title`, 90);
			check.text(item.detail, `${at}.detail`, 400);

			for (const number of check.list(item.stops, `${at}.stops`, 1, MAX_STOPS)) {
				if (!Number.isInteger(number) || number < 1 || number > stops.length) {
					check.add(`${at}.stops`, `${JSON.stringify(number)} is not a stop; the first stop is 1`);
				}
			}
		});

		if (data.flow) {
			check.text(data.flow.title, `${path}.flow.title`, 90);
			checkGraph(check, data.flow, `${path}.flow`);
		}
	},
};
