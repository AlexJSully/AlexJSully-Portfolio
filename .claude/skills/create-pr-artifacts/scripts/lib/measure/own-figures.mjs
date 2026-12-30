// Reads the figures that a command reports itself, such as `measure Queries: 14 count`.
import { CliError } from '../core/cli-error.mjs';

/**
 * A line that reports a figure: its name, its number, and the unit and direction that follow. What a program prints for a
 * number that went wrong counts as one, so that it can be refused.
 */
const OWN_FIGURE = /^measure (\S.{0,59}?): (-?(?:\d+(?:\.\d+)?|Infinity)|NaN|undefined)[ \t]*(.*?)[ \t\r]*$/gm;

/** What may follow the number. */
const UNIT = /^((?:simulated )?ms|bytes|count|fps)(?:, (more is better|neutral))?$/;

const DIRECTIONS = { 'more is better': 'more', neutral: 'neither' };

/** What is said about each direction. */
const SAID = {
	less: '',
	more: ' More is better.',
	neither: ' Neither more nor less is better.',
};

/** What each kind of figure is. */
const ABOUT = {
	'simulated ms':
		'Time that passed inside the simulation, which nobody waits for. The command worked it out and printed it.',
	other: 'Measured inside the command, which printed it.',
};

/**
 * Returns the figures that a command printed, by name.
 *
 * @param {string} stdout What it printed.
 * @param {string} shown The command, for a message.
 * @param {number} [ranMs] How long the whole command ran, in milliseconds of clock time.
 * @returns {Record<string, { value: number, unit: 'ms' | 'simulated ms' | 'bytes' | 'count' | 'fps', better: 'less' | 'more' | 'neither' }>}
 *     The figures.
 * @throws {CliError} When a figure is below 0 or no number, has a unit or an ending that is not known, or a time that the command did not run for.
 */
export function readOwnFigures(stdout, shown, ranMs = Infinity) {
	const figures = [...stdout.matchAll(OWN_FIGURE)].map(([, name, value, ending]) => {
		const [, unit, direction] = UNIT.exec(ending) ?? [];

		if (!/^\d/.test(value)) {
			throw new CliError(
				`${shown} printed \`${value}\` for \`measure ${name}\`, which is no number from 0 up; print what was counted on this commit, and leave the comparison to the page`,
			);
		}

		if (!unit) {
			throw new CliError(
				`${shown} printed \`measure ${name}\` in a form that cannot be read; end the line with \`ms\`, \`simulated ms\`, \`bytes\`, \`count\` or \`fps\`, and then with nothing, \`, more is better\` or \`, neutral\``,
			);
		}

		if (unit === 'ms' && Number(value) > ranMs) {
			throw new CliError(
				`${shown} printed ${value} ms for \`measure ${name}\`, but ran for only ${Math.round(ranMs)} ms, so no clock measured that; print time inside a game or a simulation as \`simulated ms\`, and leave out a time that was worked out`,
			);
		}

		return [
			name,
			{ value: Number(value), unit, better: DIRECTIONS[direction] ?? (unit === 'fps' ? 'more' : 'less') },
		];
	});

	return Object.fromEntries(figures);
}

/** Returns what a command printed besides its figures. */
export function withoutOwnFigures(stdout) {
	return stdout.replace(OWN_FIGURE, '');
}

/**
 * Turns the figures that a command printed into one series each.
 *
 * @param {Record<'base' | 'head', { own: ReturnType<typeof readOwnFigures> }[]>} samples The runs of each commit.
 * @param {string} group What was measured.
 * @param {string} shown The command, for a message.
 * @returns {import('./series.mjs').Series[]} The series.
 * @throws {CliError} When some run did not print one of them, or printed it in another unit or direction.
 */
export function ownSeries(samples, group, shown) {
	const all = [...samples.base, ...samples.head];
	const names = [...new Set(all.flatMap(({ own }) => Object.keys(own)))];

	return names.map((name) => {
		const { unit, better } = all.find(({ own }) => own[name]).own[name];

		if (all.some(({ own }) => own[name]?.unit !== unit || own[name].better !== better)) {
			throw new CliError(`${shown} did not print \`measure ${name}\` in ${unit} on every run`);
		}

		return {
			group,
			name: `${name[0].toUpperCase()}${name.slice(1)}`,
			about: `${ABOUT[unit] ?? ABOUT.other}${SAID[better]}`,
			unit,
			better,
			isOwn: true,
			base: samples.base.map(({ own }) => own[name].value),
			head: samples.head.map(({ own }) => own[name].value),
		};
	});
}
