import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ownSeries, readOwnFigures, withoutOwnFigures } from './own-figures.mjs';

const PRINTED = `Read 3 files
measure Queries: 14 count
measure cache hits: 9 count, more is better
measure Rows written: 120 count, neutral
measure One call: 1.84 ms
`;

describe('readOwnFigures', () => {
	it('reads the unit and the direction of each figure, and less is better unless the line says otherwise', () => {
		assert.deepEqual(readOwnFigures(PRINTED, '`x`'), {
			Queries: { value: 14, unit: 'count', better: 'less' },
			'cache hits': { value: 9, unit: 'count', better: 'more' },
			'Rows written': { value: 120, unit: 'count', better: 'neither' },
			'One call': { value: 1.84, unit: 'ms', better: 'less' },
		});
	});

	it('refuses a time that is longer than the command ran, unless it is one inside a simulation', () => {
		const read = (line) => readOwnFigures(line, '`x`', 800.4);

		assert.throws(
			() => read('measure First house: 5020 ms'),
			/`x` printed 5020 ms for `measure First house`, but ran for only 800 ms, so no clock measured that/,
		);
		assert.deepEqual(read('measure First house: 5020 simulated ms'), {
			'First house': { value: 5020, unit: 'simulated ms', better: 'less' },
		});
		assert.equal(read('measure Start: 800 ms').Start.value, 800);
	});

	it('refuses a unit or an ending that it cannot read, and ignores a line without a number', () => {
		for (const line of ['measure Queries: 14', 'measure Queries: 14 queries', 'measure Hits: 9 count, higher']) {
			assert.throws(() => readOwnFigures(line, '`x`'), /`x` printed `measure \w+` in a form that cannot be read/);
		}

		for (const value of ['-5', 'NaN', 'Infinity', 'undefined']) {
			assert.throws(
				() => readOwnFigures(`measure Delta: ${value} count`, '`x`'),
				/`x` printed `\S+` for `measure Delta`, which is no number from 0 up/,
			);
		}

		assert.deepEqual(readOwnFigures('measure Frame rate: 58.2 fps', '`x`'), {
			'Frame rate': { value: 58.2, unit: 'fps', better: 'more' },
		});
		assert.deepEqual(readOwnFigures('measure twice: cut once', '`x`'), {});
	});
});

describe('withoutOwnFigures', () => {
	it('keeps the rest of the output', () => assert.equal(withoutOwnFigures(PRINTED).trim(), 'Read 3 files'));
});

describe('ownSeries', () => {
	const run = (line) => ({ own: readOwnFigures(line, '`x`') });

	it('collects every run, and says which direction is better', () => {
		const samples = {
			base: [run('measure hits: 1 count, more is better')],
			head: [run('measure hits: 5 count, more is better')],
		};
		const [hits] = ownSeries(samples, 'Cache', '`x`');

		assert.deepEqual(
			[hits.name, hits.unit, hits.better, hits.base, hits.head],
			['Hits', 'count', 'more', [1], [5]],
		);
		assert.match(hits.about, /^Measured inside the command, which printed it\. More is better\.$/);
		assert.equal(hits.isOwn, true);
	});

	it('says that simulated time is not time that passed', () => {
		const samples = { base: [run('measure A: 5 simulated ms')], head: [run('measure A: 4 simulated ms')] };

		assert.match(ownSeries(samples, 'x', '`x`')[0].about, /^Time that passed inside the simulation, which nobody/);
	});

	it('refuses a figure that changes its unit or direction, or that a run lacks', () => {
		for (const other of ['measure A: 1 ms', 'measure A: 1 count, neutral', '']) {
			assert.throws(
				() => ownSeries({ base: [run('measure A: 1 count')], head: [run(other)] }, 'x', '`x`'),
				/did not print `measure A` in count on every run/,
			);
		}
	});
});
