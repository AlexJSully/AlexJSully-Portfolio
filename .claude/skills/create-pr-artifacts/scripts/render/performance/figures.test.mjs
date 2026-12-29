import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	FORMATS,
	formatBytes,
	formatChange,
	formatCount,
	formatMs,
	formatRange,
	isClear,
	renderBadge,
	renderName,
	renderRunsBadge,
	sayName,
	sayRuns,
	toneOf,
	toneOfRuns,
} from './figures.mjs';

const series = (base, head) => ({ base, head });

describe('formatBytes, formatMs and formatChange', () => {
	it('picks a unit and signs the change', () => {
		assert.equal(formatBytes(999), '999 B');
		assert.equal(formatBytes(1500), '1.5 kB');
		assert.equal(formatBytes(2_345_678), '2.35 MB');
		assert.equal(formatMs(1.264), '1.26 ms');
		assert.equal(formatMs(0.01234), '0.0123 ms');
		assert.equal(formatMs(120.4), '120 ms');
		assert.equal(formatMs(1500), '1.50 s');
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

describe('the name of a figure', () => {
	it('says when its time passes only inside a simulation', () => {
		const opens = { name: 'First `house`', unit: 'simulated ms' };

		assert.equal(sayName(opens), 'First `house` (simulated time)');
		assert.match(renderName(opens), /house<\/code> <span class="chip chip--amber">Simulated time<\/span>$/);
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
	it('calls less better, growth of up to 10% worse, and more than that bad', () => {
		assert.equal(toneOf(100, 90), 'better');
		assert.equal(toneOf(100, 110), 'worse');
		assert.equal(toneOf(100, 111), 'bad');
		assert.equal(toneOf(0, 5), 'bad');
	});

	it('follows the direction of the figure, and never judges a neutral one', () => {
		assert.equal(toneOf(9, 12, 'more'), 'better');
		assert.equal(toneOf(100, 95, 'more'), 'worse');
		assert.equal(toneOf(9, 3, 'more'), 'bad');
		assert.equal(toneOf(9, 90, 'neither'), 'same');
		assert.equal(toneOfRuns({ ...series([1, 1], [9, 9]), better: 'more' }), 'better');
	});

	it('calls no change, one that rounds to nothing, and runs that overlap the same', () => {
		assert.equal(toneOf(0, 0), 'same');
		assert.equal(toneOf(100_000, 100_010), 'same');
		assert.equal(toneOfRuns(series([10, 12], [11, 20])), 'same');
		assert.equal(toneOfRuns(series([10, 12], [5, 6])), 'better');
	});
});

describe('renderBadge and renderRunsBadge', () => {
	const words = ['smaller', 'larger'];

	it('says the change in words beside its colour', () => {
		assert.equal(renderBadge(100, 65, words), '<span class="chip chip--green">▼ 35% smaller</span>');
		assert.equal(renderBadge(1000, 1034, words), '<span class="chip chip--amber">▲ 3.4% larger</span>');
		assert.equal(renderBadge(100, 200, words), '<span class="chip chip--red">▲ 100% larger</span>');
		assert.equal(renderBadge(2000, 1, words), '<span class="chip chip--green">▼ more than 99% smaller</span>');
		assert.equal(renderBadge(2000, 0, words), '<span class="chip chip--green">▼ 100% smaller</span>');
		assert.equal(renderBadge(0, 5, words), '<span class="chip chip--red">▲ up from 0</span>');
	});

	it('says how much a neutral figure changed without a colour', () => {
		assert.equal(
			renderRunsBadge({ ...series([10, 10], [20, 20]), better: 'neither' }),
			'<span class="chip">▲ 100% more</span>',
		);
	});

	it('says that a count stayed the same, rather than that it is unclear', () => {
		assert.equal(renderRunsBadge(series([3, 3], [3, 3])), '<span class="chip">no change</span>');
	});

	it('stays grey without a change to report', () => {
		assert.equal(renderBadge(5, 5, words), '<span class="chip">no change</span>');
		assert.equal(renderBadge(100_000, 100_010, words), '<span class="chip">less than 0.1% change</span>');
		assert.equal(renderRunsBadge(series([1, 3], [2, 4])), '<span class="chip">no clear difference</span>');
	});
});
