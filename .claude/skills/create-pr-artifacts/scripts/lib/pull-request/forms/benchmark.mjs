// Finds what would put a synthetic figure on the performance page: a number typed into the code, and a wait of a fixed time.

/** A line for the page whose number is typed and not worked out, such as `measure Queries: 14 count`. */
const TYPED_FIGURE = /\bmeasure [^\n:]{1,60}: ?\d+(?:\.\d+)?[ \t]*(?:(?:simulated )?ms|bytes|count|fps)\b/;

/** Ways in which common languages and shells wait for a time. A timer of 0 only lets other work go first. */
const FIXED_WAITS = [
	// A name that goes on, such as `calculateSleepScore`, or that ends in `asleep` is no wait.
	/(?:(?<![Aa])sleep|(?<!A)S(?:leep|LEEP))(?:_?(?:[Ff]or|[Uu]ntil|[Aa]?[Ss]ync|[MmUuNn]?[Ss]|[Mm]illis|[Mm]icros|[Nn]anos|(?:[Mm]illi)?[Ss]econds))?\s*\(/,
	/(?:^|[\s;&|"'`])(?:start-)?sleep\s+(?:-\w+\s+)?[\d.$]/i,
	/\bset(?:Timeout|Interval)\s*\((?!\s*[A-Za-z_]\w*\s*\)|.*,\s*0\s*\))/,
	/\btimers\/promises\b/,
	/\bAtomics\.wait\s*\(/,
	/\bTask\.Delay\s*\(/,
	/\bparkNanos\s*\(/,
	/\bthreadDelay\b/,
	/\bdelay\s*\(\s*\d/,
	/\btime\.(?:After|Tick|NewTimer|NewTicker)\s*\(/,
];

/** Returns the first line that some pattern matches, with its number, or `null`. */
function findLine(text, patterns) {
	const lines = text.split('\n');
	const index = lines.findIndex((line) => patterns.some((pattern) => pattern.test(line)));

	return index < 0 ? null : { number: index + 1, line: lines[index].trim() };
}

/**
 * Finds a figure that a benchmark or a command only prints, and that nothing measured.
 *
 * @param {string} text The source or the command line.
 * @returns {{ number: number, line: string } | null} The first line with one.
 */
export const findTypedFigure = (text) => findLine(text, [TYPED_FIGURE]);

/**
 * Finds a wait of a fixed time, which would be a part of every time that is measured around it.
 *
 * @param {string} text The source or the command line.
 * @returns {{ number: number, line: string } | null} The first line with one.
 */
export const findFixedWait = (text) => findLine(text, FIXED_WAITS);
