// Formats measured figures and says whether a change is better or worse. Less is better for every figure here.
import { median } from '../../lib/measure/measure-runs.mjs';

/** The largest share of growth, in percent, that counts as slightly worse. */
const SLIGHT_GROWTH = 10;

/** The smallest share, in percent, that does not read as 0.0%. */
const SMALLEST_SHARE = 0.05;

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

/** The format of each unit a series can have. */
export const FORMATS = { ms: formatMs, bytes: formatBytes };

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
 * @param {import('../../lib/measure/measure-runs.mjs').Series} series The runs.
 * @returns {boolean} `false` when the two ranges touch, which supports no claim.
 */
export function isClear({ base, head }) {
	return Math.min(...base) > Math.max(...head) || Math.min(...head) > Math.max(...base);
}

/** Returns the size of a change as a share of the figure before, in percent. */
function shareOf(before, after) {
	return before === 0 ? Infinity : (Math.abs(after - before) / before) * 100;
}

/**
 * Judges a change, where less is better.
 *
 * @param {number} before Figure of the base commit.
 * @param {number} after Figure of the head commit.
 * @returns {'better' | 'worse' | 'bad' | 'same'} `worse` for growth of up to 10%, `bad` for more, and `same` for
 *     a change that rounds to nothing.
 */
export function toneOf(before, after) {
	if (before === after || shareOf(before, after) < SMALLEST_SHARE) {
		return 'same';
	}

	if (after < before) {
		return 'better';
	}

	return shareOf(before, after) <= SLIGHT_GROWTH ? 'worse' : 'bad';
}

/** Judges repeated runs, which are the same unless every run of one commit is above every run of the other. */
export function toneOfRuns(series) {
	return isClear(series) ? toneOf(median(series.base), median(series.head)) : 'same';
}

/** Says how much a figure changed, for example `▼ 35% less`. */
function describeShare(before, after, [less, more]) {
	if (before === after) {
		return 'no change';
	}

	const share = shareOf(before, after);

	if (share < SMALLEST_SHARE) {
		return 'less than 0.1% change';
	}

	if (before === 0) {
		return '▲ up from 0';
	}

	return `${after < before ? '▼' : '▲'} ${share < 10 ? share.toFixed(1) : Math.round(share)}% ${after < before ? less : more}`;
}

/** Renders a change as a coloured chip, in words and with an arrow so that the colour is never alone. */
export function renderBadge(before, after, words) {
	return `<span class="chip${CHIPS[toneOf(before, after)]}">${describeShare(before, after, words)}</span>`;
}

/** Renders the change between repeated runs as a chip, which is grey when they support no difference. */
export function renderRunsBadge(series) {
	return isClear(series)
		? renderBadge(median(series.base), median(series.head), ['less', 'more'])
		: '<span class="chip">no clear difference</span>';
}
