// Pairs what a page shows apart from its sentences, which are its headings and the edits that callers have to make, with
// what an auditor compares it with.
import { IMPACTS, NOTICES, impactOf } from '../../../render/contract/contract-map.mjs';
import { playsOf } from '../../runs/caller-runs.mjs';
import { listOf } from '../forms/checker.mjs';
import { rowOf } from '../forms/contract.mjs';
import { cut, numberedLines } from './locate.mjs';

/** The labels of diagrams, which are audited with their diagram, and what only names a term or a source. */
const ELSEWHERE = /^(?:terms|sources)\b|\.(?:nodes|edges|groups)\[/;

/** The most lines of a definition that an auditor is shown. */
const MAX_LINES = 40;

/**
 * Returns the headings of each page that no statement stands under. One that a statement stands under is judged with it.
 *
 * @param {{ path: string, text: string }[]} labels The titles and the labels of the data.
 * @param {import('./proofs.mjs').Entry[]} entries What the pages state.
 * @returns {import('./proofs.mjs').Entry[]} One entry for each page that has such headings.
 */
export function proveHeadings(labels, entries) {
	const judged = new Set(entries.map(({ about }) => about));
	const alone = labels.filter(({ path, text }) => !ELSEWHERE.test(path) && !judged.has(text));

	return [...Map.groupBy(alone, ({ path }) => path.split(/[.[]/)[0])].map(([page, own]) => ({
		path: `${page}.headings`,
		text: ['Headings of this page:', ...own.map(({ text }) => `- ${text}`)].join('\n'),
		isCompound: true,
		evidence: [
			{
				name: 'The rest of the page',
				text: 'A heading may say no more than the statements of its page prove. Compare each with them, and with the code.',
			},
		],
	}));
}

/** Returns the lines that define a name on one commit. */
async function readDefinition(entry, side, when, commits) {
	const { file, lines } = entry[when] ?? {};

	if (!file) {
		return [];
	}

	const [first, last] = lines;

	return [
		{
			name: `${file}, lines ${first} to ${last}, ${when} the change`,
			text: cut(numberedLines(await commits.getFile(side, file), [first, last], 0), MAX_LINES),
		},
	];
}

/**
 * Returns the edits that a contract asks of callers, with the definitions on both commits, and with what came out where the
 * code of a caller runs.
 *
 * @param {Record<string, any>} data The data, without a mistake in its form.
 * @param {import('../../project/commits.mjs').Commits} commits The two commits.
 * @returns {Promise<import('./proofs.mjs').Entry[]>} One entry for each edit.
 */
export function proveEdits({ contract = {} }, commits) {
	const edits = listOf(contract.entries).flatMap((entry, index) => (entry.calls ? [{ entry, index }] : []));

	return Promise.all(
		edits.map(async ({ entry, index }) => {
			const { calls, notice, outcome } = entry;
			const isResult = notice === 'result';

			return {
				path: `contract.entries[${index}].calls`,
				about: rowOf(entry),
				text: [
					isResult ? 'A caller has this, and what comes out differs.' : 'A caller has this, and changes it.',
					'Before:',
					calls.before,
					'After:',
					isResult ? '(the same call)' : calls.after || '(nothing)',
					`Who does nothing: ${NOTICES[notice].title}.`,
					`What it means for a caller: ${IMPACTS[impactOf(entry)].verdict}.`,
				].join('\n'),
				...(playsOf(outcome).length > 0 && { recorded: 'contract' }),
				isCompound: true,
				evidence: (
					await Promise.all([
						readDefinition(entry, 'base', 'before', commits),
						readDefinition(entry, 'head', 'after', commits),
					])
				).flat(),
			};
		}),
	);
}
