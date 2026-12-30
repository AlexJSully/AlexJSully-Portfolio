// Collects what the pages of a run state, each with what proves it, for an audit to compare.
import { isExplained } from '../../render/glossary/glossary.mjs';
import { sumOf } from '../records/record.mjs';

/** The most of a recorded run that an auditor is shown: characters of one text, items of one list, and lines. */
const MOST = { text: 160, items: 14, lines: 140 };

/** The path of a term. */
const TERM = /^terms\[(\d+)\]$/;

/**
 * Something that a page states as a fact.
 *
 * @typedef {import('../pull-request/proofs/proofs.mjs').Entry & { id: string }} Statement
 */

/**
 * What the pages of a run state.
 *
 * @typedef {object} Stated
 * @property {Statement[]} statements The statements, each once, in the order of the pages.
 * @property {Record<string, { statements: string[], sources: number }>} pages The `id` of each statement of a page, and how
 *     many sources a script found the words of for it.
 */

/** Shortens long texts and lists, and names pictures in place of their bytes. */
function shorten(_key, value) {
	if (typeof value === 'string') {
		if (value.startsWith('data:')) {
			return '(a picture)';
		}

		return value.length > MOST.text ? `${value.slice(0, MOST.text)}... (${value.length} characters)` : value;
	}

	return Array.isArray(value) && value.length > MOST.items
		? [...value.slice(0, MOST.items), `(${value.length - MOST.items} more)`]
		: value;
}

/** Describes what the scripts recorded for a page, as evidence. */
function describeRecorded({ record, result, file }) {
	const rows = JSON.stringify(record.measured, shorten, 1).split('\n');
	const { reason, review } = result;
	const pictures = [review ?? []].flat();

	return {
		name: `What the scripts recorded for ${record.name}`,
		text: [
			...(reason ? [reason] : []),
			...pictures.map((picture) => `Open this picture as well: ${picture}`),
			...rows.slice(0, MOST.lines),
			...(rows.length > MOST.lines ? [`(${rows.length - MOST.lines} more lines)`] : []),
			`All of it is in ${file}.`,
		].join('\n'),
	};
}

/**
 * Returns the sum of all that was recorded for a page, or `null` for a statement that is not about a recording. The
 * evidence leaves out pictures and shortens the rest.
 */
const sumOfRecorded = ({ recorded }, { record, result }) =>
	recorded ? sumOf(JSON.stringify([record.measured, result.sums?.video])) : null;

/** Returns whether a page shows what an entry of the data states. */
function isOn({ record, text }, { path }) {
	const term = TERM.exec(path)?.[1];

	if (term) {
		return isExplained(text, record.pr.terms[term]);
	}

	return path.startsWith(`${record.name}.`) || (path.startsWith('scene.') && Boolean(record.pr.scene));
}

/**
 * Collects what pages state.
 *
 * @param {{ record: import('../records/record.mjs').PageRecord, result: Record<string, any>, file: string, text: string }[]} pages
 *     The pages, each with the path of a file that holds what was recorded for it, and its own text.
 * @param {import('../pull-request/proofs/proofs.mjs').Entry[]} entries What the data states, with what proves it.
 * @returns {Stated} The statements.
 */
export function collectStatements(pages, entries) {
	const statements = new Map();
	const byPage = {};

	for (const page of pages) {
		const { name, pr } = page.record;
		const own = entries
			.filter((entry) => isOn(page, entry))
			.map((entry) => {
				const evidence = entry.recorded ? [...entry.evidence, describeRecorded(page)] : entry.evidence;
				const id = sumOf(JSON.stringify([entry.text, entry.about, evidence, sumOfRecorded(entry, page)]));

				return { ...entry, evidence, id };
			});
		const cited = new Set(own.flatMap(({ cites = [] }) => cites));

		own.filter(({ id }) => !statements.has(id)).forEach((statement) => statements.set(statement.id, statement));
		byPage[name] = {
			statements: [...new Set(own.map(({ id }) => id))],
			sources: [...cited].filter((id) => ['code', 'docs', 'author'].includes(pr.sources[id]?.kind)).length,
		};
	}

	return { statements: [...statements.values()], pages: byPage };
}
