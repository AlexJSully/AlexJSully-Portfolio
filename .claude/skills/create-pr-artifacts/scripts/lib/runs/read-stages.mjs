// Reads the records that a command prints for each stage, and follows each record through the stages of both commits.
import { CliError } from '../core/cli-error.mjs';
import { layOutJson } from '../core/text/compact-json.mjs';

/** The most characters in a line of data that holds a list or an object. */
const LINE_WIDTH = 90;

/** The most records that a page can show. */
export const MAX_RECORDS = 12;

/** A line that says which records come out of a stage, or which it refuses. */
const STAGE_LINE = /^(stage|refused) ([a-z][\w-]*):\s*(.+)$/i;

/** Reads the JSON of a line. */
function readJson(text, line) {
	try {
		return JSON.parse(text);
	} catch (error) {
		throw new CliError(
			`the command printed a line whose JSON cannot be read (${error.message}): ${line.slice(0, 200)}`,
		);
	}
}

/** Returns whether a value is an object with fields. */
const hasFields = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Writes the fields of a record as text, one for each value inside it, such as `address.city`.
 *
 * @param {object} record The record.
 * @param {string} [before] What stands before each name.
 * @returns {[string, string][]} Each name with its value as JSON.
 */
function flatten(record, before = '') {
	return Object.entries(record).flatMap(([name, value]) => {
		if (hasFields(value) && Object.keys(value).length > 0) {
			return flatten(value, `${before}${name}.`);
		}

		return [[before + name, JSON.stringify(value)]];
	});
}

/**
 * Writes a record as a reader sees it: the text of one that has nothing else, and any other as JSON.
 *
 * @param {Record<string, unknown>} record The record.
 * @param {string} key The field that names it.
 * @param {number} [width] The most characters in a line that holds a list or an object.
 * @returns {string[]} Its lines.
 */
export function linesOf(record, key, width = LINE_WIDTH) {
	const { [key]: _name, text, ...others } = record;
	const isText = typeof text === 'string' && Object.keys(others).length === 0;

	return isText ? text.trimEnd().split('\n') : layOutJson(JSON.stringify(record), width);
}

/**
 * Returns the lines of a file as a reader sees them. JSON keeps each value as the file writes it, laid out anew.
 *
 * @param {{ path: string, text: string }} file The file.
 * @param {number} [width] The most characters in a line that holds a list or an object.
 * @returns {string[]} Its lines.
 */
export function linesOfFile({ path, text }, width = LINE_WIDTH) {
	const isJson = path.toLowerCase().endsWith('.json');

	return (isJson && layOutJson(text, width)) || text.trimEnd().split('\n');
}

/**
 * What comes out of one stage.
 *
 * @typedef {{ records: Map<string, { value: Record<string, unknown>, fields: Record<string, string>, count: number }>, refused: Record<string, string> }} Stage
 */

/**
 * Reads what a command printed.
 *
 * @param {string} text What it printed.
 * @param {string} key The field that names a record.
 * @param {string[]} ids The stages that the commit has.
 * @returns {Record<string, Stage>} What comes out of each stage.
 * @throws {CliError} When a stage is missing or unknown, a line cannot be read, a record has no name, or two of one name differ.
 */
export function readStages(text, key, ids) {
	const found = {};

	for (const line of text.split('\n')) {
		const [, word, id, json] = STAGE_LINE.exec(line.trim()) ?? [];

		if (!word) {
			continue;
		}

		if (!ids.includes(id)) {
			throw new CliError(
				`the command printed "${word} ${id}", which is no stage of this commit: ${ids.join(', ')}`,
			);
		}

		const value = readJson(json, line);
		const stage = (found[id] ??= { records: null, refused: {} });

		if (word.toLowerCase() === 'refused') {
			if (!hasFields(value)) {
				throw new CliError(`"refused ${id}" has to hold an object with a reason for each record`);
			}

			const unread = Object.keys(value).find((name) => typeof value[name] !== 'string');

			if (unread !== undefined) {
				throw new CliError(
					`"refused ${id}" has to hold an object with a reason in words for each record, and that of "${unread}" is ${JSON.stringify(value[unread]).slice(0, 200)}`,
				);
			}

			Object.assign(stage.refused, value);
			continue;
		}

		stage.records ??= new Map();

		for (const record of [value].flat()) {
			const name = record?.[key];

			if (name === undefined || name === null) {
				throw new CliError(
					`a record of stage "${id}" has no \`${key}\`: ${JSON.stringify(record).slice(0, 200)}`,
				);
			}

			const fields = Object.fromEntries(flatten(record));
			const earlier = stage.records.get(String(name));

			if (earlier && isAltered(earlier.fields, fields)) {
				throw new CliError(
					`stage "${id}" has two records with the \`${key}\` "${name}" that differ, and the page shows one of a name: print each under a name of its own`,
				);
			}

			stage.records.set(String(name), { value: record, fields, count: (earlier?.count ?? 0) + 1 });
		}
	}

	const missing = ids.filter((id) => !found[id]?.records);

	if (missing.length > 0) {
		throw new CliError(
			`the command printed no line "stage <id>: [...]" for ${missing.join(', ')}. A stage from which nothing comes prints an empty list. It printed:\n${text.slice(0, 600)}`,
		);
	}

	return found;
}

/**
 * What happens to one record at one stage.
 *
 * @typedef {{ is: 'passed' | 'altered' | 'refused' | 'left' | 'absent' | 'new', reason?: string, count: number, before: Record<string, unknown>, value: Record<string, unknown> | null }} Step
 *     `left` says that it goes in and does not come out, and that nothing says why. `absent` says that it never went in, and
 *     `new` that it was not there at the start. `before` is the record as it goes in, with the fields that were printed here.
 */

/** Returns whether two versions of a record differ in some field. */
const isAltered = (before, after) =>
	Object.keys(before).length !== Object.keys(after).length ||
	Object.keys(before).some((name) => before[name] !== after[name]);

/** Returns the names of all fields that some record has after a stage. */
const fieldsOf = (stage) => new Set([...(stage?.records.values() ?? [])].flatMap(({ fields }) => Object.keys(fields)));

/** Returns a record with only the fields that are named, each with all that is inside it. */
function keepFields(record, names, before = '') {
	return Object.fromEntries(
		Object.entries(record).flatMap(([name, value]) => {
			const path = before + name;

			if (names.has(path)) {
				return [[name, value]];
			}

			const kept = hasFields(value) ? keepFields(value, names, `${path}.`) : {};

			return Object.keys(kept).length > 0 ? [[name, kept]] : [];
		}),
	);
}

/**
 * Follows one record through the stages of one commit. A field that no record of either commit has after a stage was not
 * printed there, which does not say that the stage drops it.
 */
function follow(name, ids, stages, others) {
	const steps = {};
	let last = null;
	let isIn = false;

	for (const [index, id] of ids.entries()) {
		const here = stages[id].records.get(name);
		const reason = stages[id].refused[name];
		const printed = others[id] && fieldsOf(stages[id]).union(fieldsOf(others[id]));
		const came = last && printed ? keepFields(last.value, printed) : (last?.value ?? {});
		const isOther = here && last && isAltered(Object.fromEntries(flatten(came)), here.fields);
		const is = here
			? [
					[!last && index > 0, 'new'],
					[isOther, 'altered'],
					[true, 'passed'],
				]
			: [
					[reason !== undefined, 'refused'],
					[isIn, 'left'],
					[true, 'absent'],
				];

		steps[id] = {
			is: is.find(([applies]) => applies)[1],
			reason,
			count: here?.count ?? 0,
			before: came,
			value: here?.value ?? null,
		};
		last = here ?? last;
		isIn = Boolean(here);
	}

	return steps;
}

/**
 * Returns the stages that a commit has.
 *
 * @param {{ id: string, only?: 'base' | 'head' }[]} stages The stages, in order.
 * @param {'base' | 'head'} side The commit.
 * @returns {string[]} Their ids, in order.
 */
export const stageIds = (stages, side) => stages.filter(({ only }) => !only || only === side).map(({ id }) => id);

/**
 * Follows every record through both commits.
 *
 * @param {{ id: string, only?: 'base' | 'head' }[]} stages The stages, in order.
 * @param {{ base: Record<string, Stage>, head: Record<string, Stage> }} sides What comes out of each stage.
 * @returns {{ name: string, base: Record<string, Step>, head: Record<string, Step>, partsAt: string[], isAlike: boolean, reaches: { base: boolean, head: boolean } }[]}
 *     Each record, with the stages that both commits have and at which it comes out in another way.
 * @throws {CliError} When there are more records than a page can show.
 */
export function followRecords(stages, sides) {
	const ids = { base: stageIds(stages, 'base'), head: stageIds(stages, 'head') };
	const names = [
		...new Set(
			['base', 'head'].flatMap((side) =>
				ids[side].flatMap((id) => [...sides[side][id].records.keys(), ...Object.keys(sides[side][id].refused)]),
			),
		),
	];

	if (names.length > MAX_RECORDS) {
		throw new CliError(`the command prints ${names.length} records, and the page shows ${MAX_RECORDS}; take fewer`);
	}

	const fieldsAt = (side, id, name) => sides[side][id].records.get(name)?.fields ?? null;

	return names.map((name) => {
		const [base, head] = [
			['base', 'head'],
			['head', 'base'],
		].map(([side, other]) => follow(name, ids[side], sides[side], sides[other]));
		const partsAt = ids.base.filter(
			(id) =>
				ids.head.includes(id) &&
				(JSON.stringify([base[id].count, base[id].reason]) !==
					JSON.stringify([head[id].count, head[id].reason]) ||
					isAltered(fieldsAt('base', id, name) ?? {}, fieldsAt('head', id, name) ?? {})),
		);
		// A stage that only one commit has makes a difference when it does something to the record.
		const isTouched = [
			[base, ids.base, ids.head],
			[head, ids.head, ids.base],
		].some(([steps, own, others]) =>
			own.some((id) => !others.includes(id) && !['passed', 'absent'].includes(steps[id].is)),
		);

		return {
			name,
			base,
			head,
			partsAt,
			isAlike: partsAt.length === 0 && !isTouched,
			reaches: { base: base[ids.base.at(-1)].count > 0, head: head[ids.head.at(-1)].count > 0 },
		};
	});
}
