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

	it('refuses a unit or an ending that it cannot read, and ignores a line without a number', () => {
		for (const line of ['measure Queries: 14', 'measure Queries: 14 queries', 'measure Hits: 9 count, higher']) {
			assert.throws(() => readOwnFigures(line, '`x`'), /`x` printed `measure \w+` in a form that cannot be read/);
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
		assert.match(hits.about, /More is better\.$/);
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
