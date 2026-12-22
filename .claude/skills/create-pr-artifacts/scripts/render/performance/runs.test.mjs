import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderRuns } from './runs.mjs';

const series = (base, head, rest = {}) => ({ group: 'Parse `a <b>`', name: 'Time', unit: 'ms', base, head, ...rest });

describe('renderRuns', () => {
	it('draws every run on one scale from zero, coloured by the result, and escapes the name', () => {
		const html = renderRuns([series([50, 60, 70], [80, 90, 100])]);

		assert.equal(html.match(/<i /g).length, 6);
		assert.match(html, /--x:100\.0%" title="100 ms"/);
		assert.match(html, /--x:50\.0%" title="50 ms"/);
		assert.match(html, /class="runs tone--bad"/);
		assert.match(html, /<code>a &lt;b&gt;<\/code>/);
	});

	it('names a measurement once over all its figures, and lists every run in one table', () => {
		const html = renderRuns([
			series([5, 6], [4, 4]),
			series([9, 9], [9, 9], { name: 'Peak memory', unit: 'bytes' }),
		]);

		assert.equal(html.match(/<h3>/g).length, 1);
		assert.equal(html.match(/<table>/g).length, 1);
		assert.match(html, /<td>Time<\/td><td>5 ms, 6 ms<\/td><td>4 ms, 4 ms<\/td>/);
	});

	it('folds the whole program away when it also reports figures of its own', () => {
		const html = renderRuns([series([5], [4]), series([50], [40], { around: true })]);

		assert.match(html, /5 ms[\s\S]*<summary>Show the whole program[\s\S]*50 ms/);
		assert.ok(!renderRuns([series([50], [40], { around: false })]).includes('whole program'));
	});

	it('renders nothing when nothing was measured', () => assert.equal(renderRuns([]), ''));
});
