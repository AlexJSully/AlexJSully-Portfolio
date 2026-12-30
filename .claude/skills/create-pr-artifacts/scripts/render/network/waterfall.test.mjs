import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readCalls } from '../../lib/runs/read-calls.mjs';
import { madeCall } from '../../test-support/calls.mjs';
import { groupCalls, renderWaterfall } from './waterfall.mjs';

const nameOf = ({ path }) => path;
const only = (calls) => calls.map(() => ({ change: 'only' }));

describe('groupCalls', () => {
	it('joins four or more calls in a row that ask for the like, and no fewer', () => {
		const calls = (count) => readCalls(Array.from({ length: count }, (_, id) => madeCall(`/users/${id}`, id * 20)));
		const sizes = (list) => groupCalls(list, only(list), nameOf).map((row) => row.calls.length);

		assert.deepEqual(sizes(calls(4)), [4]);
		assert.deepEqual(sizes(calls(3)), [1, 1, 1]);
	});

	it('keeps a call that fails apart from those that do not', () => {
		const calls = readCalls(
			[0, 1, 2, 3, 4].map((id) => madeCall(`/users/${id}`, id * 20, { status: id === 4 ? 500 : 200 })),
		);

		assert.deepEqual(
			groupCalls(calls, only(calls), nameOf).map((row) => row.calls.length),
			[4, 1],
		);
	});

	it('keeps calls that fail in another way apart, because one row says how all of its calls ended', () => {
		const calls = readCalls(
			[404, 404, 404, 404, 403].map((status, id) => madeCall(`/users/${id}`, id * 20, { status })),
		);

		assert.deepEqual(
			groupCalls(calls, only(calls), nameOf).map((row) => row.calls.length),
			[4, 1],
		);
	});
});

describe('groupCalls, for calls that do something specific', () => {
	it('keeps a repeat apart from the calls beside it, so that its chip is never lost', () => {
		const calls = readCalls([0, 1, 2, 3, 3, 4].map((id, at) => madeCall(`/users/${id}`, at * 20)));

		assert.deepEqual(
			groupCalls(calls, only(calls), nameOf).map((row) => row.calls.length),
			[4, 1, 1],
		);
	});
});

describe('renderWaterfall', () => {
	const scale = { steps: 4, names: true, nameOf };

	it('draws a bar for each call and a line for a pause, with words for whoever sees neither', () => {
		const calls = readCalls([madeCall('/a', 0, { status: 503 }), madeCall('/a', 110)]);
		const marks = [{ change: 'same' }, { change: 'only' }];
		const html = renderWaterfall('head', { calls, marks, figures: { calls: 2 } }, scale);

		assert.match(html, /<i class="bad" style="--x:0\.00%;--w:25\.00%" data-tip="step 1: status 503/);
		assert.match(html, /<u style="--x:25\.00%;--w:25\.00%"><\/u><i class="good" style="--x:50\.00%/);
		assert.match(
			html,
			/<small>Rates<\/small><span class="did"><span class="chip chip--behaviour"><span class="sign" aria-hidden="true">↻<\/span>Retry 1<\/span> after a pause of 100 ms/,
		);
		assert.match(html, /<span class="sr"> on step 3, <\/span>/);
		assert.match(html, /Only after the change: /);
		assert.match(html, /503 failed/);
	});

	it('lets a long address break before a part of it, and not inside a word', () => {
		const calls = readCalls([madeCall('/v1/apps/<id>/webConfig', 0)]);

		assert.match(
			renderWaterfall('head', { calls, marks: only(calls), figures: { calls: 1 } }, scale),
			/<code translate="no">GET \/v1<wbr>\/apps<wbr>\/&lt;id&gt;<wbr>\/webConfig<\/code>/,
		);
	});

	it('draws the same for answers that take longer, and numbers steps in place of a clock', () => {
		const draw = (ms) => {
			const calls = readCalls([0, 1, 2].map((at) => madeCall(`/${at}`, at * ms, { end: (at + 1) * ms })));

			return renderWaterfall('base', { calls, marks: only(calls), figures: { calls: 3 } }, scale);
		};

		assert.equal(draw(10), draw(900));
		assert.doesNotMatch(draw(10), /\d m?s\b/);
		assert.match(draw(10), /<span class="unit">Step<\/span><div><span style="--x:12\.50%">1<\/span>/);
	});

	it('numbers at most eight of many steps', () => {
		const html = renderWaterfall('base', { calls: [], marks: [], figures: { calls: 0 } }, { ...scale, steps: 30 });

		assert.deepEqual(
			[...html.matchAll(/%">(\d+)<\/span>/g)].map(([, number]) => Number(number)),
			[1, 5, 9, 13, 17, 21, 25, 29],
		);
	});

	it('folds what is beyond twelve rows, and says when there is no call', () => {
		const calls = readCalls(Array.from({ length: 14 }, (_, id) => madeCall(`/${'x'.repeat(id + 1)}`, id)));
		const html = renderWaterfall('base', { calls, marks: only(calls), figures: { calls: 14 } }, scale);

		assert.match(html, /<details class="fold"><summary>2 more rows</);
		assert.match(renderWaterfall('base', { calls: [], marks: [], figures: { calls: 0 } }, scale), /No call at all/);
	});
});
