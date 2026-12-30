import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeVerdict } from './verdict.mjs';

const NOTHING = { built: null, pageLoad: null, pageRuns: [], timings: [] };
const TIME = { group: 'Start', name: 'Time', unit: 'ms', base: [100, 110, 120], head: [50, 55, 60] };
const MEMORY = { group: 'Start', name: 'Peak memory', unit: 'bytes', base: [10, 12], head: [11, 13] };
const QUERIES = { group: 'Report', name: 'Queries', unit: 'count', base: [3, 3], head: [3, 3] };
const size = (gzip) => ({ groups: { JavaScript: { raw: gzip * 3, gzip } } });

describe('describeVerdict', () => {
	for (const [what, changes, expected] of [
		['one figure', { timings: [TIME] }, '1 figure: 1 better.'],
		[
			'several figures of several measurements',
			{ timings: [TIME, { ...TIME, better: 'more' }, MEMORY], pageRuns: [QUERIES] },
			'4 figures: 1 better, 1 worse, 1 the same, 1 with no clear difference.',
		],
		[
			'a figure that is no better or worse for having changed, and one that barely moved',
			{
				timings: [
					{ ...QUERIES, better: 'neither', head: [5, 5] },
					{ ...QUERIES, base: [100_000, 100_000], head: [100_010, 100_010] },
				],
			},
			'2 figures: 1 neither better nor worse, 1 changed by under 0.1%.',
		],
		[
			'a figure by the two runs that are farthest apart, as its card does',
			{ timings: [{ ...TIME, head: [120.05, 125, 130] }] },
			'1 figure: 1 worse.',
		],
		['a figure that was 0', { timings: [{ ...QUERIES, base: [0, 0], head: [2, 2] }] }, '1 figure: 1 worse.'],
		[
			'sizes, and leaves out the time around the measured part',
			{
				timings: [{ ...TIME, around: true }],
				built: { base: size(1000), head: size(1006) },
				pageLoad: { base: size(1000), head: size(1000) },
			},
			'2 figures: 1 worse, 1 the same.',
		],
	]) {
		it(`counts ${what}`, () => assert.equal(describeVerdict({ ...NOTHING, ...changes }), expected));
	}
});
