import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareRuns } from '../../lib/runs/compare-runs.mjs';
import { readCalls } from '../../lib/runs/read-calls.mjs';
import { PULL, madeCall } from '../../test-support/calls.mjs';
import { SERVICE } from '../../test-support/forms.mjs';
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
		assert.match(html, /played by a stand-in on this computer, with made-up answers\./);
	});

	it('writes addresses short where they are alike, and lists them in full', () => {
		const calls = [madeCall('/s?db=a&page=1', 0), madeCall('/s?db=a&page=2', 20)];
		const html = page([situation([run([calls[0]])], [run(calls)])]);

		assert.match(html, /GET \/s\?…&amp;page=2/);
		assert.match(html, /Show every address in full<\/summary>.*GET \/s\?db=a&amp;page=2/);
		assert.doesNotMatch(page([situation([run(once)], [run([])])]), /every address in full/);
	});

	it('shows what is sent and what comes out where they differ', () => {
		const html = page([
			situation([run(once)], [run([madeCall('/a', 0, { sent: 'day 2' })], { text: 'bad', exit: null })]),
		]);

		assert.match(html, /What is sent differs/);
		assert.match(html, /<h3>What comes out<\/h3>/);
		assert.match(html, /It did not end in 30 seconds/);
	});

	it('says so when what is sent differs only in a part that is not shown', () => {
		const sends = (content) => [run([madeCall('/a', 0, { sent: 'day 1', content })])];
		const html = page([situation(sends('1'), sends('2'))]);

		assert.match(html, /What is sent differs/);
		assert.match(html, /differs only in what is not shown: after the first 600 characters, or in a private value/);
	});

	it('folds the calls of a situation that is there to show no difference, and says who answers for the project', () => {
		const same = situation([run(once)], [run(once)], { control: 'It stays so.' });
		const html = page([situation([run(once)], [run([])]), same], [{ ...SERVICE, kind: 'own' }]);

		assert.match(html, /The same call on both commits\.<\/strong> It stays so\./);
		assert.match(html, /<summary>Show the calls<\/summary>/);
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
