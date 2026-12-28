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
		['one measurement', { timings: [TIME, MEMORY] }, 'Time is 50% lower. No clear difference: Peak memory.'],
		[
			'several measurements',
			{ timings: [TIME, MEMORY, QUERIES] },
			'Start: Time is 50% lower. Report: Queries stays at 3. No clear difference: Peak memory (Start).',
		],
		[
			'figures whose names hold a comma',
			{ timings: [MEMORY, { ...MEMORY, name: 'Work, loading' }] },
			'No clear difference: Peak memory; Work, loading.',
		],
		['a figure that was 0', { timings: [{ ...QUERIES, base: [0, 0], head: [2, 2] }] }, 'Queries is up from 0.'],
		[
			'sizes, and no time around the measured part',
			{
				timings: [{ ...TIME, around: true }],
				built: { base: size(1000), head: size(1006) },
				pageLoad: { base: size(1000), head: size(1000) },
			},
			'Built files: 0.6% larger, compressed. First load: the same size.',
		],
	]) {
		it(`says what ${what} found`, () => assert.equal(describeVerdict({ ...NOTHING, ...changes }), expected));
	}
});
