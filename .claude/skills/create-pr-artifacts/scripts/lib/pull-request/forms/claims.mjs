// Finds measured values in what a model wrote, because only a script may put a figure on a page.
import { NOT_REVIEWED, kindOf } from '../applicability.mjs';

/** Kinds of files whose numbers are no settings of the project. */
const NO_SETTINGS = [...NOT_REVIEWED, 'docs'];

const NUMBER = String.raw`\d+(?:[.,_]\d+)*`;
const COMPARED =
	'(?:faster|slower|quicker|smaller|larger|bigger|lighter|heavier|shorter|longer|less|more|fewer|lower|higher|better|worse)';

/** A comparison, such as `3 times faster`, `67% lower`, `twice as fast` or `by 40%`. */
const COMPARISON = new RegExp(
	[
		String.raw`(?:${NUMBER}\s*(?:%|percent|x|×|times|-?fold)|\b(?:twice|two|three|four|five|ten|many)(?:\s+times)?|\bhalf)\s+(?:as\s+(?:fast|slow|quick|small|large|big|light|heavy|long|short|much|many|often|high|low)|the\s+(?:time|size|memory|cost))\b`,
		String.raw`(?:${NUMBER}\s*(?:%|percent|x|×|times|-?fold)|\b(?:two|three|four|five|ten|many)\s+times)\s+${COMPARED}\b`,
		String.raw`\bby\s+(?:(?:about|around|almost|nearly|over|up to|more than)\s+)?${NUMBER}\s*(?:%|percent\b)`,
		String.raw`${NUMBER}\s*(?:x|×|-?fold)\s+(?:speed-?up|improvement|increase|decrease|reduction)\b`,
	].join('|'),
	'i',
);

/** An amount with a unit that something is measured in, and how many of the smallest unit each unit holds. */
const AMOUNT =
	/(?<![\w.,])(\d+(?:[.,_]\d+)*)(?:\s*(%|percent\b|[kmgt]i?b\b|bytes?\b|ms\b|milliseconds?\b|seconds?\b|minutes?\b|hours?\b|fps\b)|\s+(s)\b|(?<=(?<!\d)\d{1,2}(?:\.\d+)?)(s)\b|\s+([\w-]+\s+(?:per|a)\s+(?:second|minute|hour))\b)/gi;

/** The factors by which code may write an amount of each unit in another one. */
const FACTORS = [
	[/^(?:%|percent)$/i, [1, 0.01]],
	[/^k/i, [1, 1000, 1024]],
	[/^mi?b$/i, [1, 1000, 1024, 1000 ** 2, 1024 ** 2]],
	[/^[gt]/i, [1, 1000, 1024, 1000 ** 2, 1024 ** 2, 1000 ** 3, 1024 ** 3]],
	[/^(?:ms|milli)/i, [1, 0.001]],
	[/^s/i, [1, 1000]],
	[/^m/i, [1, 60, 60_000]],
	[/^h/i, [1, 60, 3600, 3_600_000]],
];

/** Reads a number as people and as code write it, with `,` or `_` between thousands. */
const numberOf = (text) => Number(text.replace(/[,_](?=\d{3}(?!\d))/g, '').replace(',', '.'));

/** Returns a number in a form in which small errors of a product do not matter. */
const keyOf = (value) => value.toPrecision(9);

/**
 * Returns the numbers in a piece of code.
 *
 * @param {string} code The code.
 * @returns {Set<string>} The numbers, in the form that {@link findClaim} looks for.
 */
export const numbersIn = (code) =>
	new Set([...code.matchAll(/\d+(?:[._]\d+)*/g)].map(([number]) => keyOf(numberOf(number))));

/**
 * Returns the numbers in the code that a pull request touches, which are settings that a text may name.
 *
 * @param {{ path: string, patch?: string }[]} files The changed files.
 * @returns {Set<string>} The numbers, in the form that {@link findClaim} looks for.
 */
export function numbersInCode(files) {
	const code = files.filter(({ path }) => !NO_SETTINGS.includes(kindOf(path))).map(({ patch = '' }) => patch);
	const rows = code.flatMap((patch) => patch.split('\n').filter((line) => !line.startsWith('@@')));

	return numbersIn(rows.join('\n'));
}

/**
 * Finds the first measured value in a text: a comparison, or an amount that the changed code does not hold.
 *
 * @param {string} text The text.
 * @param {Set<string>} [known] The numbers in the changed code.
 * @returns {{ words: string, isCompared: boolean } | null} The words, or `null` when there is none.
 */
export function findClaim(text, known = new Set()) {
	const compared = COMPARISON.exec(text);

	if (compared) {
		return { words: compared[0].trim(), isCompared: true };
	}

	const measured = [...text.matchAll(AMOUNT)].find(([, number, ...units]) => {
		const unit = units.find(Boolean);
		const factors = FACTORS.find(([pattern]) => pattern.test(unit))?.[1] ?? [1];

		return !factors.some((factor) => known.has(keyOf(numberOf(number) * factor)));
	});

	return measured ? { words: measured[0].trim(), isCompared: false } : null;
}
