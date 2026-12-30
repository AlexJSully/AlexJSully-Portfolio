import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderChip } from '../colours/chip.mjs';
import {
	FORMATS,
	TONE_STYLE,
	formatBytes,
	formatChange,
	formatCount,
	formatMs,
	formatOf,
	formatRange,
	isClear,
	keepTogether,
	renderBadge,
	renderName,
	renderRunsBadge,
	sayName,
	sayPair,
	sayRuns,
	toneOf,
	toneOfRuns,
} from './figures.mjs';

const series = (base, head) => ({ base, head });

describe('TONE_STYLE', () => {
	it('shows what is before the change as a ring, and what is after it as a full dot', () => {
		assert.match(TONE_STYLE, /\.key\{[^}]*border:3px solid var\(--older\)/);
		assert.match(TONE_STYLE, /\.key\[class\*=tone\]\{[^}]*background:var\(--tone\)/);
		assert.doesNotMatch(TONE_STYLE, /--older:/);
	});
});

describe('keepTogether', () => {
	it('keeps each number on the line of its unit, and lets words wrap', () => {
		assert.equal(keepTogether('1.5 kB to 2 MB'), '1.5\u00a0kB to 2\u00a0MB');
		assert.equal(keepTogether('16.7 ms'), '16.7\u00a0ms');
		assert.equal(keepTogether('12,500'), '12,500');
		assert.equal(keepTogether('3 steps'), '3 steps');
	});
});

describe('formatBytes, formatMs and formatChange', () => {
	it('picks a unit and signs the change', () => {
		assert.equal(formatBytes(999), '999 B');
		assert.equal(formatBytes(1500), '1.5 kB');
		assert.equal(formatBytes(2_345_678), '2.35 MB');
		assert.equal(formatMs(1.264), '1.26 ms');
		assert.equal(formatMs(0.01234), '0.0123 ms');
		assert.equal(formatMs(120.4), '120 ms');
		assert.equal(formatMs(1500), '1.50 s');
		assert.equal(formatMs(999.7), '1.00 s');
		assert.equal(formatBytes(999_960), '1.00 MB');
		assert.deepEqual(sayPair([999.7, 1000.4], formatMs), ['999.7 ms', '1.000 s']);
		assert.equal(formatChange(1000, 1500), '+500 B (+50.0%)');
		assert.equal(formatChange(1500, 1000), '−500 B (−33.3%)');
		assert.equal(formatChange(0, 10), '+10 B');
		assert.equal(formatChange(5, 5), 'no change');
	});
});

describe('formatCount', () => {
	it('separates thousands and keeps one decimal', () => {
		assert.equal(formatCount(14), '14');
		assert.equal(formatCount(12_500), '12,500');
		assert.equal(formatCount(2.55), '2.6');
	});
});

describe('FORMATS', () => {
	it('writes a frame rate with its unit, and a score with three decimals', () => {
		assert.equal(FORMATS.fps(59.94), '59.9 fps');
		assert.equal(FORMATS.score(0.0512), '0.051');
	});
});

describe('formatRange', () => {
	it('gives both ends, or one value when they read the same', () => {
		assert.equal(formatRange([90, 30, 60], formatMs), '30 ms to 90 ms');
		assert.equal(formatRange([30.1, 30.2], formatMs), '30 ms');
	});
});

describe('sayRuns', () => {
	it('gives the median of runs that are clearly apart or all the same, and the range of any others', () => {
		const apart = { ...series([10, 12, 13], [20, 21, 22]), unit: 'ms' };

		assert.deepEqual([sayRuns(apart, 'base'), sayRuns(apart, 'head')], ['12 ms', '21 ms']);
		assert.equal(sayRuns({ ...series([3, 3], [3, 3]), unit: 'count' }, 'head'), '3');
		assert.equal(sayRuns({ ...series([10, 14], [12, 15]), unit: 'ms' }, 'base'), '10 ms to 14 ms');
	});
});

describe('formatOf and sayPair', () => {
	it('write as many digits as two different figures need to read as different', () => {
		const close = { ...series([17.3, 17.4, 17.5], [16.5, 16.6, 16.7]), unit: 'ms' };

		assert.deepEqual([sayRuns(close, 'base'), sayRuns(close, 'head')], ['17.4 ms', '16.6 ms']);
		assert.equal(formatOf(close)(17.44), '17.4 ms');
		assert.deepEqual(sayPair([1_204_000, 1_196_000], formatBytes), ['1.204 MB', '1.196 MB']);
		assert.deepEqual(sayPair([59.94, 59.86], FORMATS.fps), ['59.94 fps', '59.86 fps']);
		assert.deepEqual(sayPair([1.2341, 1.2342], formatMs), ['1.2341 ms', '1.2342 ms']);
		assert.deepEqual(sayPair([1504, 1496], formatMs), ['1.504 s', '1.496 s']);
	});

	it('write no more digits for figures that are the same, already differ, or are too close to tell apart', () => {
		assert.deepEqual(sayPair([17.4, 17.4], formatMs), ['17 ms', '17 ms']);
		assert.deepEqual(sayPair([17.4, 12.2], formatMs), ['17 ms', '12 ms']);
		assert.deepEqual(sayPair([17.400001, 17.4], formatMs), ['17 ms', '17 ms']);
		assert.equal(formatOf({ ...series([17.4, 19], [16.6, 18]), unit: 'ms' })(17.4), '17 ms');
	});
});

describe('the name of a figure', () => {
	it('says when its time passes only inside a simulation', () => {
		const opens = { name: 'First `house`', unit: 'simulated ms' };

		assert.equal(sayName(opens), 'First `house` (simulated time)');
		assert.match(
			renderName(opens),
			/house<\/code> <span class="chip chip--made"><span class="sign" aria-hidden="true">✎<\/span>Simulated time<\/span>$/,
		);
		assert.equal(FORMATS['simulated ms'](5020), '5.02 s');
		assert.deepEqual(
			[sayName({ ...opens, unit: 'ms' }), renderName({ name: 'A', unit: 'ms' })],
			['First `house`', 'A'],
		);
	});
});

describe('isClear', () => {
	it('claims a difference only when the ranges do not touch', () => {
		assert.equal(isClear(series([10, 12], [12, 13])), false);
		assert.equal(isClear(series([10, 12], [13, 14])), true);
	});
});

describe('toneOf and toneOfRuns', () => {
	it('calls less better, and any growth worse', () => {
		assert.equal(toneOf(100, 90), 'better');
		assert.equal(toneOf(100, 110), 'worse');
		assert.equal(toneOf(100, 111), 'worse');
		assert.equal(toneOf(0, 5), 'worse');
	});

	it('follows the direction of the figure, and never judges a neutral one', () => {
		assert.equal(toneOf(9, 12, 'more'), 'better');
		assert.equal(toneOf(100, 95, 'more'), 'worse');
		assert.equal(toneOf(9, 3, 'more'), 'worse');
		assert.equal(toneOf(9, 90, 'neither'), 'same');
		assert.equal(toneOfRuns({ ...series([1, 1], [9, 9]), better: 'more' }), 'better');
	});

	it('calls no change, one that rounds to nothing, and runs that overlap the same', () => {
		assert.equal(toneOf(0, 0), 'same');
		assert.equal(toneOf(100_000, 100_010), 'same');
		assert.equal(toneOfRuns(series([10, 12], [11, 20])), 'same');
		assert.equal(toneOfRuns(series([10, 12], [5, 6])), 'better');
		assert.equal(toneOfRuns(series([100, 120], [120.05, 130])), 'worse');
	});
});

describe('renderBadge and renderRunsBadge', () => {
	const words = ['smaller', 'larger'];

	it('says the change in words beside its colour', () => {
		assert.equal(renderBadge(100, 65, words), renderChip('better', '35% smaller', '▼'));
		assert.equal(renderBadge(1000, 1034, words), renderChip('worse', '3.4% larger', '▲'));
		assert.equal(renderBadge(100, 200, words), renderChip('worse', '100% larger', '▲'));
		assert.equal(renderBadge(2000, 1, words), renderChip('better', 'more than 99% smaller', '▼'));
		assert.equal(renderBadge(2000, 0, words), renderChip('better', '100% smaller', '▼'));
		assert.equal(renderBadge(0, 5, words), renderChip('worse', 'up from 0', '▲'));
	});

	it('says how much a neutral figure changed without a colour', () => {
		assert.equal(
			renderRunsBadge({ ...series([10, 10], [20, 20]), better: 'neither' }),
			renderChip('fact', '100% more', '▲'),
		);
	});

	it('says that a count stayed the same, rather than that it is unclear', () => {
		assert.equal(renderRunsBadge(series([3, 3], [3, 3])), renderChip('fact', 'no change'));
	});

	it('stays grey without a change to report', () => {
		assert.equal(renderBadge(5, 5, words), renderChip('fact', 'no change'));
		assert.equal(renderBadge(100_000, 100_010, words), renderChip('fact', 'under 0.1% change'));
		assert.equal(renderRunsBadge(series([1, 3], [2, 4])), renderChip('fact', 'no clear difference'));
	});
});
