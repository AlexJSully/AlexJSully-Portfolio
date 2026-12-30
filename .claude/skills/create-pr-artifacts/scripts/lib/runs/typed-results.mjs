// Finds a result that is written in the program that calls the project, where only the project's own code may decide it.

/** The fewest characters of a value, and of a part of a sentence, that say where it is from. */
const LEAST_VALUE = 4;
const LEAST_WORDS = 8;
const LEAST_DIGITS = 3;

/** A text in quotes, as most languages write one. */
const LITERAL = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;

/** A place inside a text that a program fills in, such as `${name}`, `{name}`, `%s` or `#{name}`. */
const HOLE = /[$#]?\{[^}]*\}|%[a-z]/gi;

/** Returns every value inside a record, at any depth, and each line of a text. */
function valuesIn(value) {
	if (typeof value === 'object' && value !== null) {
		return Object.values(value).flatMap(valuesIn);
	}

	return typeof value === 'string' ? value.split('\n').map((line) => line.trim()) : [value];
}

/** Returns whether a value is long enough to tell where it is from. */
const isTelling = (value) =>
	typeof value === 'string'
		? value.length >= LEAST_VALUE
		: typeof value === 'number' && String(value).replace(/\D/g, '').length >= LEAST_DIGITS;

/** Returns the parts of sentences that a program holds. */
const sentencesIn = (program) =>
	[...program.matchAll(LITERAL)]
		.flatMap(([, , text]) => text.split(HOLE))
		.map((part) => part.trim())
		.filter((part) => part.length >= LEAST_WORDS && /\s/.test(part));

/**
 * Finds a value that comes out of a stage, that no record holds that goes in, and that is written in the program.
 *
 * @param {string[]} programs The program and the commands.
 * @param {string[]} given What goes in and what is read beside it.
 * @param {Record<string, import('./read-stages.mjs').Stage>[]} sides What comes out of each stage of each commit.
 * @returns {{ stage: string, value: string } | null} The first one, or `null`.
 */
export function findTypedResult(programs, given, sides) {
	const program = programs.join('\n');
	const known = given.join('\n');
	const sentences = sentencesIn(program).filter((part) => !known.includes(part));

	for (const [stage, { records, refused }] of sides.flatMap(Object.entries)) {
		const values = [...records.values(), ...Object.values(refused)].flatMap((item) => valuesIn(item.value ?? item));

		for (const value of values) {
			const text = String(value);
			const isWritten = isTelling(value) && !known.includes(text) && program.includes(text);

			if (isWritten || sentences.some((part) => text.includes(part))) {
				return { stage, value: text };
			}
		}
	}

	return null;
}
