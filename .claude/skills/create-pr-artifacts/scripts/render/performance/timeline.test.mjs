import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderTimeline } from './timeline.mjs';

const SERIES = { name: 'Slowest frames', unit: 'ms', base: [50], head: [17] };

describe('renderTimeline', () => {
	it('draws both commits on the same scales, with the limit of 60 frames a second', () => {
		const trace = {
			base: [
				[0, 16.7],
				[500, 100],
				[1000, 16.7],
			],
			head: [
				[0, 16.7],
				[2000, 16.7],
			],
		};
		const html = renderTimeline({ ...SERIES, trace });

		assert.match(html, /aria-label="Slowest frames over time, before: most 100 ms"/);
		assert.match(html, /<path d="M0\.0 50\.3L150\.0 2\.0L300\.0 50\.3"\/>/);
		assert.match(html, /<path d="M0\.0 50\.3L600\.0 50\.3"\/>/);
		assert.equal(html.match(/<line [^>]*y1="50\.3"/g).length, 2);
		assert.match(html, /<span>2\.0 s<\/span>/);
	});

	it('keeps an even run low, and draws no limit for memory', () => {
		const trace = { base: [[0, 16.7]], head: [[100, 16.7]] };

		assert.match(renderTimeline({ ...SERIES, trace }), /M0\.0 30\.9/);
		assert.doesNotMatch(renderTimeline({ ...SERIES, unit: 'bytes', trace }), /<line|Dashed/);
	});

	it('draws nothing for a figure that has no course', () => assert.equal(renderTimeline(SERIES), ''));
});
