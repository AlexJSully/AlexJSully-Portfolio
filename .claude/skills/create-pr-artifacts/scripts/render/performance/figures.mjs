// Formats measured figures and says whether a change is better or worse.
import { median } from '../../lib/measure/series.mjs';
import { renderChip } from '../colours/chip.mjs';
import { inlineCode } from '../text/html.mjs';

/** The smallest share, in percent, that does not read as 0.0%. */
export const SMALLEST_SHARE = 0.05;

/**
 * Marks of both commits. What is before is a ring and what is after is a full dot, so that no colour has to tell them
 * apart, and the colours of the commit after are those of the tags.
 */
export const TONE_STYLE = `
.tone--better{--tone:var(--better)}.tone--worse{--tone:var(--worse)}.tone--same{--tone:var(--fg)}
.key{display:inline-block;box-sizing:border-box;width:12px;height:12px;border:3px solid var(--older);border-radius:50%}
.key[class*=tone]{border-color:var(--tone);background:var(--tone)}
@media (forced-colors:active){.key{forced-color-adjust:none}}
`;

/** The group of the tag that carries each tone. */
const GROUPS = { better: 'better', worse: 'worse', same: 'fact' };

/** The most digits that are added to tell two figures apart. */
const MORE_DIGITS = 3;

/**
 * Returns a size with a unit, in steps of 1000 as browsers show it, with more digits where they are asked for. The figure
 * is below 1000 also once it is rounded.
 */
export function formatBytes(bytes, more = 0) {
	if (Math.abs(bytes) < 1000) {
		return `${bytes} B`;
	}

	const thousands = (bytes / 1000).toFixed(1 + more);

	return Math.abs(thousands) < 1000 ? `${thousands} kB` : `${(bytes / 1_000_000).toFixed(2 + more)} MB`;
}

/** Returns a time in milliseconds, with three digits below 10, or in seconds, with more digits where they are asked for. */
export function formatMs(ms, more = 0) {
	const rounded = Number(ms < 10 ? ms.toPrecision(3 + more) : ms.toFixed(more));

	return rounded < 1000 ? `${rounded} ms` : `${(ms / 1000).toFixed(2 + more)} s`;
}

/**
 * Keeps each figure of a text on one line with its unit.
 *
 * @param {string} text One or more figures, for example `1.5 kB to 2 MB`.
 * @returns {string} The same text, with a space between number and unit that does not break.
 */
export const keepTogether = (text) => text.replace(/(\d) (B|kB|MB|ms|s|fps)\b/g, '$1\u00a0$2');

/** Returns a number of things, with at most one decimal, or more where they are asked for. */
export function formatCount(count, more = 0) {
	return count.toLocaleString('en-CA', { maximumFractionDigits: 1 + more });
}

/** Returns a frame rate, with at most one decimal, or more where they are asked for. */
const formatFps = (rate, more = 0) => `${formatCount(rate, more)} fps`;

/** Returns a number without a unit that is mostly far below 1, with more digits where they are asked for. */
const formatScore = (score, more = 0) => score.toLocaleString('en-CA', { maximumFractionDigits: 3 + more });

/** The format of each unit a series can have, which takes a figure and how many more digits than usual to write. */
export const FORMATS = {
	ms: formatMs,
	'simulated ms': formatMs,
	bytes: formatBytes,
	count: formatCount,
	fps: formatFps,
	score: formatScore,
};

/** Returns a format with as many digits as two figures need to read as different, or the usual ones when none are enough. */
function apart([before, after], format) {
	const digits = Array.from({ length: MORE_DIGITS + 1 }, (_, more) => more);
	const enough = digits.find((more) => format(before, more) !== format(after, more)) ?? 0;

	return (value) => format(value, enough);
}

/**
 * Writes the figures of both commits, so that two that differ do not read as the same.
 *
 * @param {[number, number]} figures The figure before and the one after.
 * @param {(value: number, more?: number) => string} format One of {@link FORMATS}.
 * @returns {string[]} Both figures.
 */
export const sayPair = (figures, format) => figures.map(apart(figures, format));

/**
 * Returns the format in which the runs of a figure are written: with more digits than usual where the medians of runs that
 * support a difference would read as the same.
 *
 * @param {import('../../lib/measure/series.mjs').Series} series The runs of both commits.
 * @returns {(value: number) => string} The format.
 */
export function formatOf(series) {
	const { unit, base, head } = series;

	return isClear(series) ? apart([median(base), median(head)], FORMATS[unit]) : (value) => FORMATS[unit](value);
}

/** Returns the name of a figure as text, which says so when its time passes only inside a simulation. */
export const sayName = ({ name, unit }) => (unit === 'simulated ms' ? `${name} (simulated time)` : name);

/** Renders the name of a figure, with a mark on time that passes only inside a simulation. */
export function renderName({ name, unit }) {
	return `${inlineCode(name)}${unit === 'simulated ms' ? ` ${renderChip('made', 'Simulated time')}` : ''}`;
}

/** Describes the lowest and highest of several values, or the one value they all show. */
export function formatRange(values, format) {
	const [low, high] = [Math.min(...values), Math.max(...values)].map((value) => format(value));

	return low === high ? low : `${low} to ${high}`;
}

/** Describes a change in size as an amount and a share, for example `+1.2 kB (+3.4%)`. */
export function formatChange(base, head) {
	const change = head - base;

	if (change === 0) {
		return 'no change';
	}

	const sign = change > 0 ? '+' : '−';
	const share = base > 0 ? ` (${sign}${((Math.abs(change) / base) * 100).toFixed(1)}%)` : '';

	return `${sign}${formatBytes(Math.abs(change))}${share}`;
}

/**
 * Returns whether every run of one commit is above every run of the other.
 *
 * @param {import('../../lib/measure/series.mjs').Series} series The runs.
 * @returns {boolean} `false` when the two ranges touch, which supports no claim.
 */
export function isClear({ base, head }) {
	return Math.min(...base) > Math.max(...head) || Math.min(...head) > Math.max(...base);
}

/** Returns whether every run of both commits gave the same value. */
export function isUnchanged({ base, head }) {
	return [...base, ...head].every((value) => value === base[0]);
}

/** Returns the size of a change as a share of the figure before, in percent. It is `Infinity` from 0. */
export function shareOf(before, after) {
	return before === 0 ? Infinity : (Math.abs(after - before) / before) * 100;
}

/**
 * Judges a change.
 *
 * @param {number} before Figure of the base commit.
 * @param {number} after Figure of the head commit.
 * @param {'less' | 'more' | 'neither'} [better] Which direction is an improvement.
 * @returns {'better' | 'worse' | 'same'} `same` for a change that rounds to nothing or that is neither better nor worse.
 */
export function toneOf(before, after, better = 'less') {
	if (better === 'neither' || before === after || shareOf(before, after) < SMALLEST_SHARE) {
		return 'same';
	}

	return after < before === (better === 'less') ? 'better' : 'worse';
}

/**
 * Returns the two runs, one of each commit, that are closest to each other and the two that are farthest apart. Every pair
 * of runs lies between them, so these are the limits of what the runs support.
 *
 * @param {import('../../lib/measure/series.mjs').Series} series Runs that do not overlap.
 * @returns {{ closest: [number, number], farthest: [number, number] }} The figure before and the one after of each pair.
 */
export function limitsOf({ base, head }) {
	const [low, high] = [Math.min, Math.max].map((pick) => ({ base: pick(...base), head: pick(...head) }));

	return low.head > high.base
		? { closest: [high.base, low.head], farthest: [low.base, high.head] }
		: { closest: [low.base, high.head], farthest: [high.base, low.head] };
}

/**
 * Judges repeated runs by the two that are farthest apart, so that every difference that is said in words has a tone. They
 * are the same unless every run of one commit is above every run of the other.
 */
export function toneOfRuns(series) {
	return isClear(series) ? toneOf(...limitsOf(series).farthest, series.better) : 'same';
}

/**
 * Says how much a figure that differs has changed. A share that would round to nothing or to everything is given as a limit.
 *
 * @param {number} before Figure of the base commit.
 * @param {number} after Figure of the head commit.
 * @param {[string, string]} words What to call less and more.
 * @returns {string} For example `35% less`.
 */
export function sayShare(before, after, [less, more]) {
	if (before === 0) {
		return 'up from 0';
	}

	const share = shareOf(before, after);
	const word = after < before ? less : more;

	if (share < SMALLEST_SHARE) {
		return `under 0.1% ${word}`;
	}

	if (after > 0 && after < before && Math.round(share) === 100) {
		return `more than 99% ${word}`;
	}

	return `${share < 10 ? share.toFixed(1) : Math.round(share)}% ${word}`;
}

/**
 * Says how much runs that do not overlap differ, from the two that are closest to each other to the two that are farthest
 * apart, because one share would read as more exact than the runs are.
 *
 * @param {import('../../lib/measure/series.mjs').Series} series The runs.
 * @returns {string} For example `40% to 190% more`, or one share when every run of a commit gave the same figure.
 */
export function sayRunsShare(series) {
	const words = ['less', 'more'];
	const { closest, farthest } = limitsOf(series);
	const [least, most] = [closest, farthest].map(([before, after]) => sayShare(before, after, words));

	if (least === most || least.startsWith('more than')) {
		return least;
	}

	if (farthest[0] === 0) {
		return `at least ${least}`;
	}

	return shareOf(...closest) < SMALLEST_SHARE ? `up to ${most}` : `${least.replace(/ \w+$/, '')} to ${most}`;
}

/** Returns the arrow of a change, which tells its direction without a colour. */
const arrowOf = (before, after) => (after < before ? '▼' : '▲');

/**
 * Says what the runs of one commit come to: their median where the runs support a difference, and their range where they do
 * not, because the middle of such runs would read as a difference.
 *
 * @param {import('../../lib/measure/series.mjs').Series} series The runs of both commits.
 * @param {'base' | 'head'} side The commit.
 * @returns {string} The figure with its unit.
 */
export function sayRuns(series, side) {
	const format = formatOf(series);

	return isClear(series) || isUnchanged(series) ? format(median(series[side])) : formatRange(series[side], format);
}

/** Renders a change as a tag, in words and with an arrow so that the colour is never alone. */
export function renderBadge(before, after, words, better) {
	if (before === after) {
		return renderChip('fact', 'no change');
	}

	return shareOf(before, after) < SMALLEST_SHARE
		? renderChip('fact', 'under 0.1% change')
		: renderChip(GROUPS[toneOf(before, after, better)], sayShare(before, after, words), arrowOf(before, after));
}

/** Renders the change between repeated runs as a tag, which has no colour when they support no difference. */
export function renderRunsBadge(series) {
	if (isUnchanged(series)) {
		return renderChip('fact', 'no change');
	}

	if (!isClear(series)) {
		return renderChip('fact', 'no clear difference');
	}

	return renderChip(GROUPS[toneOfRuns(series)], sayRunsShare(series), arrowOf(...limitsOf(series).closest));
}
