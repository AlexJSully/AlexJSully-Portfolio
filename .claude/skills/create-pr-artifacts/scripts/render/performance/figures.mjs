// Formats measured figures and says whether a change is better or worse.
import { median } from '../../lib/measure/series.mjs';
import { inlineCode } from '../html.mjs';

/** The largest share of a change for the worse, in percent, that counts as slightly worse. */
const SLIGHT_CHANGE = 10;

/** The smallest share, in percent, that does not read as 0.0%. */
export const SMALLEST_SHARE = 0.05;

/** Colours of the commit before, and of the commit after by how it compares. */
export const TONE_STYLE = `
:root{--before:light-dark(#0969da,#388bfd)}
.tone--better{--tone:light-dark(#1a7f37,#2ea043)}
.tone--worse{--tone:light-dark(#9a6700,#d29922)}
.tone--bad{--tone:light-dark(#cf222e,#f85149)}
.tone--same{--tone:light-dark(#59636e,#9198a1)}
.key{display:inline-block;width:11px;height:11px;border-radius:3px;background:var(--tone,var(--before))}
`;

/** The chip that carries each tone. */
const CHIPS = { better: ' chip--green', worse: ' chip--amber', bad: ' chip--red', same: '' };

/** Returns a size with a unit, in steps of 1000 as browsers show it. */
export function formatBytes(bytes) {
	const size = Math.abs(bytes);

	if (size < 1000) {
		return `${bytes} B`;
	}

	return size < 1_000_000 ? `${(bytes / 1000).toFixed(1)} kB` : `${(bytes / 1_000_000).toFixed(2)} MB`;
}

/** Returns a time in milliseconds, with three digits below 10, or in seconds. */
export function formatMs(ms) {
	if (ms < 1000) {
		return `${ms < 10 ? Number(ms.toPrecision(3)) : Math.round(ms)} ms`;
	}

	return `${(ms / 1000).toFixed(2)} s`;
}

/** Returns a number of things, with at most one decimal. */
export function formatCount(count) {
	return count.toLocaleString('en-CA', { maximumFractionDigits: 1 });
}

/** Returns a frame rate, with at most one decimal. */
const formatFps = (rate) => `${formatCount(rate)} fps`;

/** Returns a number without a unit that is mostly far below 1. */
const formatScore = (score) => score.toLocaleString('en-CA', { maximumFractionDigits: 3 });

/** The format of each unit a series can have. */
export const FORMATS = {
	ms: formatMs,
	'simulated ms': formatMs,
	bytes: formatBytes,
	count: formatCount,
	fps: formatFps,
	score: formatScore,
};

/** Returns the name of a figure as text, which says so when its time passes only inside a simulation. */
export const sayName = ({ name, unit }) => (unit === 'simulated ms' ? `${name} (simulated time)` : name);

/** Renders the name of a figure, with a mark on time that passes only inside a simulation. */
export function renderName({ name, unit }) {
	return `${inlineCode(name)}${unit === 'simulated ms' ? ' <span class="chip chip--amber">Simulated time</span>' : ''}`;
}

/** Describes the lowest and highest of several values, or the one value they all show. */
export function formatRange(values, format) {
	const [low, high] = [Math.min(...values), Math.max(...values)].map(format);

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
 * @returns {'better' | 'worse' | 'bad' | 'same'} `worse` for a change of up to 10% in the wrong direction, `bad` for
 *     more, and `same` for a change that rounds to nothing or that is neither better nor worse.
 */
export function toneOf(before, after, better = 'less') {
	if (better === 'neither' || before === after || shareOf(before, after) < SMALLEST_SHARE) {
		return 'same';
	}

	if (after < before === (better === 'less')) {
		return 'better';
	}

	return shareOf(before, after) <= SLIGHT_CHANGE ? 'worse' : 'bad';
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
 * Judges repeated runs by the two that are closest to each other. They are the same unless every run of one commit is above
 * every run of the other.
 */
export function toneOfRuns(series) {
	return isClear(series) ? toneOf(...limitsOf(series).closest, series.better) : 'same';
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

/** Says how much a figure changed, with an arrow, for example `▼ 35% less`. */
function describeShare(before, after, words) {
	if (before === after) {
		return 'no change';
	}

	return shareOf(before, after) < SMALLEST_SHARE
		? 'under 0.1% change'
		: `${after < before ? '▼' : '▲'} ${sayShare(before, after, words)}`;
}

/**
 * Says what the runs of one commit come to: their median where the runs support a difference, and their range where they do
 * not, because the middle of such runs would read as a difference.
 *
 * @param {import('../../lib/measure/series.mjs').Series} series The runs of both commits.
 * @param {'base' | 'head'} side The commit.
 * @returns {string} The figure with its unit.
 */
export function sayRuns(series, side) {
	const format = FORMATS[series.unit];

	return isClear(series) || isUnchanged(series) ? format(median(series[side])) : formatRange(series[side], format);
}

/** Renders a change as a coloured chip, in words and with an arrow so that the colour is never alone. */
export function renderBadge(before, after, words, better) {
	return `<span class="chip${CHIPS[toneOf(before, after, better)]}">${describeShare(before, after, words)}</span>`;
}

/** Renders the change between repeated runs as a chip, which is grey when they support no difference. */
export function renderRunsBadge(series) {
	if (isUnchanged(series)) {
		return '<span class="chip">no change</span>';
	}

	if (!isClear(series)) {
		return '<span class="chip">no clear difference</span>';
	}

	const [before, after] = limitsOf(series).closest;

	return `<span class="chip${CHIPS[toneOfRuns(series)]}">${after < before ? '▼' : '▲'} ${sayRunsShare(series)}</span>`;
}
