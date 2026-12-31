import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareRuns } from '../../lib/runs/compare-runs.mjs';
import { readCalls } from '../../lib/runs/read-calls.mjs';
import { madeCall } from '../../test-support/calls.mjs';
import { assertClear } from '../../test-support/contrast.mjs';
import { SERVICE } from '../../test-support/forms.mjs';
import { PULL, mainOf, textOf } from '../../test-support/pull-request.mjs';
import { renderNetwork } from './network.mjs';

const run = (calls, rest) => ({ calls: readCalls(calls), text: 'ok', exit: 0, ...rest });
const once = [madeCall('/a', 0, { sent: 'day 1' })];
const page = (cases, services = [SERVICE]) =>
	renderNetwork(PULL, { summary: 'It asks <again>.', files: [], services, cases });
const situation = (base, head, rest) => ({
	title: 'It fails',
	command: 'node a.js',
	...compareRuns({ base, head }),
	...rest,
});

describe('renderNetwork', () => {
	it('opens with the first situation and what differs in it, and shows the figures that do', () => {
		const html = page([situation([run(once)], [run([...once, madeCall('/b', 20)])])]);

		assert.match(html, /<h1>It fails: 2 calls instead of 1<\/h1>/);
		assert.match(html, /It asks &lt;again&gt;\./);
		assert.match(html, /<small>Calls<\/small>.*<s>1<\/s> → .*2<\/span>/);
		assert.match(html, /What comes out is the same/);
		assert.match(textOf(html), /played by a stand-in on this computer, with synthetic answers\./);
	});

	it('says what differs once: in the figures, or in a sentence where no figure differs', () => {
		const more = page([situation([run(once)], [run([...once, madeCall('/b', 20)])])]);
		const other = page([situation([run(once)], [run([madeCall('/b', 0)])])]);

		assert.doesNotMatch(more, /<p class="said">/);
		assert.match(more, /<p class="kept">The same before and after: at most 1 call at the same time\.<\/p>/);
		assert.match(other, /<strong>1 call, to another method or address\.<\/strong>/);
		assert.doesNotMatch(other, /<ul class="tiles">/);
	});

	it('does not call figures the same where the runs that are drawn differ too little to tell', () => {
		const pair = [madeCall('/a', 0), madeCall('/b', 5)];
		const apart = [madeCall('/a', 0), madeCall('/b', 20)];

		assert.match(
			page([situation([run(apart), run(apart), run(pair)], [run(pair), run(pair), run(apart)])]),
			/No clear difference: at most 1 call at the same time before and at most 2 calls at the same time after\./,
		);
	});

	it('gives each situation its own ways to compare', () => {
		const one = situation([run(once)], [run([])]);
		const html = page([one, one]);

		assert.match(html, /name="mode-calls-0" value="split" autocomplete="off" checked>Top and bottom/);
		assert.match(html, /name="mode-calls-1"/);
	});

	it('shows nothing that depends on how long a synthetic answer takes', () => {
		const chain = (ms, count) =>
			run(Array.from({ length: count }, (_, at) => madeCall(`/${at}`, at * ms, { end: (at + 1) * ms })));
		const draw = (ms) => page([situation([chain(ms, 3)], [chain(ms, 1)])]);

		assert.equal(draw(10), draw(90));
		assert.doesNotMatch(mainOf(draw(90)), />[^<]*\d\s?(?:ms|s|seconds)\b/);
		assert.match(draw(90), /Bars show the order of the calls, not how long they took\./);
	});

	it('says that a slower service can have more calls open at once, where a stand-in answered', () => {
		const pair = [madeCall('/a', 0), madeCall('/b', 5)];
		const draw = (services) => page([situation([run(once)], [run(pair)])], services);

		assert.match(
			draw([SERVICE]),
			/A real service can answer more slowly, and then more calls can be open at the same time\./,
		);
		assert.doesNotMatch(draw([]), /A real service/);
	});

	it('shows how long the code itself paused, and says so', () => {
		const failed = madeCall('/a', 0, { status: 503 });
		const html = page([situation([run([failed])], [run([failed, madeCall('/a', 160)])])]);

		assert.match(html, /<small>Pause before retries<\/small>.*<s>none<\/s> → .*150 ms<\/span>/);
		assert.match(html, /how long the project&#39;s own code waited|how long the project's own code waited/);
		assert.doesNotMatch(page([situation([run(once)], [run([])])]), /own code waited/);
	});

	it('explains the chips of the calls in the legend, only where one has a chip', () => {
		const failed = madeCall('/a', 0, { status: 503 });
		const draw = (calls) => textOf(page([situation([run([failed])], [run(calls)])]));

		assert.match(draw([failed, madeCall('/a', 160)]), /Retry: the same call again, after a failure\./);
		assert.doesNotMatch(draw([failed, madeCall('/b', 20)]), /Retry:|Repeat:|Other service:/);
	});

	it('says who answered before it shows any call, and marks what comes out as synthetic', () => {
		const html = page([situation([run(once)], [run([], { text: 'bad' })])]);

		assert.ok(html.indexOf('Who answered the calls') < html.indexOf('<h2>It fails'));
		assert.match(
			html,
			/<h3>What comes out<\/h3><p class="synthetic"><span class="chip chip--made"><span class="sign" aria-hidden="true">✎<\/span>Synthetic data</,
		);
		assert.doesNotMatch(mainOf(page([situation([run(once)], [run([])])], [])), /Synthetic data/);
	});

	it('writes addresses short where they are alike, and lists them in full', () => {
		const calls = [madeCall('/s?db=a&page=1', 0), madeCall('/s?db=a&page=2', 20)];
		const html = page([situation([run([calls[0]])], [run(calls)])]);

		assert.match(html, /GET \/s\?…&amp;page=2/);
		assert.match(html, /Every address in full<\/summary>.*GET \/s\?db=a&amp;page=2/);
		assert.doesNotMatch(page([situation([run(once)], [run([])])]), /every address in full/i);
	});

	it('shows what is sent and what comes out where they differ', () => {
		const html = page([
			situation([run(once)], [run([madeCall('/a', 0, { sent: 'day 2' })], { text: 'bad', exit: null })]),
		]);

		assert.match(html, /What is sent differs/);
		assert.match(html, /<h3>What comes out<\/h3>/);
		assert.match(html, /It did not end in 30 seconds/);
	});

	it('says that a mark at the end of what is sent can come from the cut, only where one is cut', () => {
		const draw = (sent) => page([situation([run(once)], [run([madeCall('/a', 0, { sent })])])]);
		const note = /A mark on the last line can come from that\./;

		assert.match(draw('x'.repeat(600)), note);
		assert.doesNotMatch(draw('day 2'), note);
	});

	it('says so when what is sent differs only in a part that is not shown', () => {
		const sends = (content) => [run([madeCall('/a', 0, { sent: 'day 1', content })])];
		const html = page([situation(sends('1'), sends('2'))]);

		assert.match(html, /What is sent differs/);
		assert.match(html, /differs only in what is not shown: after the first 600 characters, or in a private value/);
	});

	it('lets a reader fold the calls of a situation that is there to show no difference, and says who answers for the project', () => {
		const same = situation([run(once)], [run(once)], { control: 'It stays so.' });
		const html = page([situation([run(once)], [run([])]), same], [{ ...SERVICE, kind: 'own' }]);

		assert.match(html, /The same call on both commits\.<\/strong> It stays so\./);
		assert.match(html, /<details class="fold" open><summary>The calls<\/summary>/);
		assert.match(html, /A call without such an answer reached the real code/);
	});

	it('says when the runs of a commit differ, and what a page could not reach', () => {
		const html = page([situation([run(once, { blocked: ['ads.example.com'] }), run([])], [run(once)])]);

		assert.match(html, /not every run of a commit made the same calls/);
		assert.match(
			page([situation([run(once, { blocked: ['ads.example.com'] })], [run([])])]),
			/ads\.example\.com<\/code>, which was blocked/,
		);
	});
});

describe('what stands on the page', () => {
	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(page([situation([run(once)], [run([...once, madeCall('/b', 5, { sent: 'day 1' })])])])));
});
