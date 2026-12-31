import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeVerdict, headVerdict } from './verdict.mjs';

const NOTHING = { built: null, pageLoad: null, pageRuns: [], timings: [] };
const TIME = { group: 'Start', name: 'Time', unit: 'ms', base: [100, 110, 120], head: [50, 55, 60] };
const MEMORY = { group: 'Start', name: 'Peak memory', unit: 'bytes', base: [10, 12], head: [11, 13] };
const QUERIES = { group: 'Report', name: 'Queries', unit: 'count', base: [3, 3], head: [3, 3] };
const size = (gzip) => ({ groups: { JavaScript: { raw: gzip * 3, gzip } } });

describe('describeVerdict', () => {
	for (const [what, changes, expected] of [
		[
			'the runs behind the only figure',
			{ timings: [TIME] },
			'The runs gave 100 ms to 120 ms before, and 50 ms to 60 ms after.',
		],
		[
			'the runs behind the only figure that is better or worse, and the others',
			{ timings: [TIME, MEMORY] },
			'The runs gave 100 ms to 120 ms before, and 50 ms to 60 ms after. 2 figures: 1 better, 1 with no clear difference.',
		],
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
			'The runs gave 100 ms to 120 ms before, and 120 ms to 130 ms after.',
		],
		[
			'a figure that was 0',
			{ timings: [{ ...QUERIES, base: [0, 0], head: [2, 2] }] },
			'The runs gave 0 before, and 2 after.',
		],
		[
			'sizes, and leaves out the time around the measured part',
			{
				timings: [{ ...TIME, around: true }],
				built: { base: size(1000), head: size(1006) },
				pageLoad: { base: size(1000), head: size(1000) },
			},
			'The files take 1.00 kB before, and 1.01 kB after. 2 figures: 1 worse, 1 the same.',
		],
	]) {
		it(`says ${what}`, () => assert.equal(describeVerdict({ ...NOTHING, ...changes }), expected));
	}
});

describe('headVerdict', () => {
	for (const [what, changes, expected] of [
		['names the only figure that is better or worse', { timings: [TIME, MEMORY] }, 'Start: Time 40% to 58% less'],
		[
			'names the size that is',
			{ timings: [MEMORY], built: { base: size(1000), head: size(1200) } },
			'Built files, compressed: 20% larger',
		],
		[
			'counts several',
			{ timings: [TIME, { ...TIME, name: 'Rate', better: 'more' }], pageRuns: [{ ...TIME, group: 'Page' }] },
			'2 figures better, 1 worse',
		],
		['counts those of one kind', { timings: [TIME, { ...TIME, group: 'Stop' }] }, '2 figures better'],
		['says when none is', { timings: [MEMORY, QUERIES] }, 'No figure is clearly better or worse'],
		[
			'leaves out the whole program',
			{ timings: [{ ...TIME, around: true }] },
			'No figure is clearly better or worse',
		],
	]) {
		it(what, () => assert.equal(headVerdict({ ...NOTHING, ...changes }), expected));
	}
});
