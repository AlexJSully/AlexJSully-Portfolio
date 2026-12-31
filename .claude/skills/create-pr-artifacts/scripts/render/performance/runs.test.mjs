import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RUNS_STYLE, renderFigures, renderTable } from './runs.mjs';

const GROUP = 'Parse `a <b>`';
const series = (base, head, rest = {}) => ({ group: GROUP, name: 'Time', unit: 'ms', base, head, ...rest });

describe('renderFigures', () => {
	it('draws every run on one scale from zero, coloured by the result, and escapes the name', () => {
		const html = renderFigures(GROUP, [series([50, 60, 70], [80, 90, 100])]);

		assert.equal(html.match(/<i /g).length, 6);
		assert.match(html, /--x:100\.0%" data-tip="After, run 3 of 3: 100 ms"/);
		assert.match(html, /--x:50\.0%" data-tip="Before, run 1 of 3: 50 ms"/);
		assert.match(html, /class="figure tone--worse"/);
		assert.match(html, /<h2>Every run: Parse <code translate="no">a &lt;b&gt;<\/code><\/h2>/);
	});

	it('draws a run before the change as a ring and one after it as a full dot, so that no colour has to tell them apart', () => {
		const html = renderFigures(GROUP, [series([5, 9], [6, 8])]);

		assert.equal(html.match(/class="track track--before"/g).length, 1);
		assert.match(RUNS_STYLE, /\.track--before i\{border:[\d.]+px solid var\(--side\);background:var\(--card\)\}/);
	});

	it('writes each run with the digits that tell the two commits apart, in the chart and in the table', () => {
		const close = [series([17.4, 17.5], [16.5, 16.6])];

		assert.match(renderFigures(GROUP, close), /data-tip="Before, run 1 of 2: 17\.4 ms"/);
		assert.match(renderTable(close), /<td>17\.4 ms, 17\.5 ms<\/td><td>16\.5 ms, 16\.6 ms<\/td>/);
	});

	it('puts the verdict and the values beside the dots, and a range where the runs support no difference', () => {
		const html = renderFigures(GROUP, [series([20, 22], [10, 12]), series([5, 9], [6, 8], { name: 'Wait' })]);

		assert.match(
			html,
			/<h3>Time<\/h3><span class="chip chip--better"><span class="sign" aria-hidden="true">▼<\/span>40% to 55% less<.*<span>21\u00a0ms<.*<strong>11\u00a0ms</,
		);
		assert.match(
			html,
			/<h3>Wait<\/h3><span class="chip chip--fact">no clear.*<span>5\u00a0ms to 9\u00a0ms<.*<strong>6\u00a0ms to 8\u00a0ms</,
		);
	});

	it('writes the numbers at both ends of its scale, which starts at zero', () => {
		const html = renderFigures(GROUP, [series([50, 60, 70], [80, 90, 100])]);

		assert.match(html, /<div class="scale"><span>0\u00a0ms<\/span><span>100\u00a0ms<\/span><\/div>/);
	});

	it('sets the whole program apart when it also reports figures of its own', () => {
		const html = renderFigures(GROUP, [series([5], [4]), series([50], [40], { around: true })]);

		assert.match(html, /5 ms[\s\S]*<summary>The whole program[\s\S]*50 ms/);
		assert.ok(!renderFigures(GROUP, [series([50], [40], { around: false })]).includes('whole program'));
	});

	it('draws the course of a figure that has one across the whole card', () => {
		const trace = { base: [[0, 17]], head: [[0, 17]] };
		const html = renderFigures(GROUP, [series([17], [17], { trace }), series([1], [1])]);

		assert.equal(html.match(/figure--long/g).length, 1);
		assert.equal(html.match(/class="timeline"/g).length, 1);
	});
});

describe('renderTable', () => {
	it('lists every run in one table', () => {
		const html = renderTable([
			series([5, 6], [4, 4]),
			series([9, 9], [9, 9], { name: 'Peak memory', unit: 'bytes' }),
		]);

		assert.equal(html.match(/<table>/g).length, 1);
		assert.match(html, /<td>Time<\/td><td>5 ms, 6 ms<\/td><td>4 ms, 4 ms<\/td>/);
	});

	it('renders nothing when nothing was measured', () => assert.equal(renderTable([]), ''));
});
