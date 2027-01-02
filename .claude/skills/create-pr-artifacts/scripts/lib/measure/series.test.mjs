import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CliError } from '../core/cli-error.mjs';
import { alternate, median, onCommit, toSeries } from './series.mjs';

describe('median', () => {
	it('takes the middle, or the mean of the two in the middle', () => {
		assert.equal(median([30, 10, 20]), 20);
		assert.equal(median([40, 10, 20, 30]), 25);
	});
});

describe('onCommit', () => {
	it('names the commit in a problem, and leaves a defect as it is', async () => {
		const defect = new TypeError('x');

		await assert.rejects(
			onCommit('head', () => Promise.reject(new CliError('it broke'))),
			/^CliError: it broke on the head commit$/,
		);
		await assert.rejects(
			onCommit('head', () => Promise.reject(new CliError('it broke:\nline 1\nline 2'))),
			({ message }) => message === 'it broke on the head commit:\nline 1\nline 2',
		);
		await assert.rejects(
			onCommit('head', () => Promise.reject(defect)),
			(error) => error === defect,
		);
	});
});

describe('alternate and toSeries', () => {
	it('takes turns, leaves out the first run of each commit, and drops a figure that a run lacks', async () => {
		const order = [];
		const samples = await alternate(
			{ fewest: 2, most: 5 },
			() => false,
			async (side) => {
				order.push(side);

				return { ms: order.length, memory: order.length === 3 ? NaN : 1 };
			},
		);

		assert.deepEqual(order, ['base', 'head', 'head', 'base', 'base', 'head']);
		assert.deepEqual(
			toSeries(samples, [
				{ key: 'ms', name: 'Time' },
				{ key: 'memory', name: 'Memory' },
			]),
			[{ name: 'Time', base: [4, 5], head: [3, 6] }],
		);
	});

	it('refuses a time, a size or a count below zero, unless the project printed it', () => {
		const samples = { base: [{ ms: 5 }], head: [{ ms: -42 }] };

		assert.throws(
			() => toSeries(samples, [{ key: 'ms', name: 'Work', unit: 'ms' }]),
			({ message, isUnfair }) => isUnfair && /"Work" came out as -42/.test(message),
		);
		assert.equal(toSeries(samples, [{ key: 'ms', name: 'Delta', unit: 'ms', isOwn: true }]).length, 1);
	});

	it('keeps the course of the run whose figure is in the middle', () => {
		const run = (rate) => ({ rate, traces: { rate: [[0, rate]] } });
		const samples = { base: [run(30), run(10), run(20)], head: [run(5), run(7), run(6)] };

		assert.deepEqual(toSeries(samples, [{ key: 'rate', name: 'Rate' }])[0].trace, {
			base: [[0, 20]],
			head: [[0, 6]],
		});
	});
});
