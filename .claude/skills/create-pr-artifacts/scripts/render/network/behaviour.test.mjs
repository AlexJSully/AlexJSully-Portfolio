import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readCalls } from '../../lib/runs/read-calls.mjs';
import { madeCall } from '../../test-support/calls.mjs';
import { explainBehaviours, renderBehaviour } from './behaviour.mjs';

const FAILS = { status: 503 };
const wordsOf = (html) => html.replace(/<[^>]*>/g, '');
const chipsOf = (calls) => readCalls(calls).map((call) => wordsOf(renderBehaviour([call])));

describe('renderBehaviour', () => {
	it('gives a call that does nothing specific no chip', () =>
		assert.deepEqual(chipsOf([madeCall('/a', 0), madeCall('/b', 20), madeCall('/c', 40, FAILS)]), ['', '', '']));

	it('counts the retries of a call, and says how long the caller paused', () =>
		assert.deepEqual(chipsOf([madeCall('/a', 0, FAILS), madeCall('/a', 110, FAILS), madeCall('/a', 122)]), [
			'',
			'↻Retry 1 after a pause of 100 ms',
			'↻Retry 2 without a pause',
		]));

	it('says no single pause for retries in one row that paused differently', () => {
		const retries = [
			{ retry: 1, waitedMs: 100 },
			{ retry: 1, waitedMs: 200 },
		];

		assert.match(wordsOf(renderBehaviour(retries)), /Retry 1 after a pause of 200 ms at most/);
	});

	it('names a call that is made again without a failure', () =>
		assert.deepEqual(chipsOf([madeCall('/a', 0), madeCall('/a', 20)]), ['', '↻Repeat']));

	it('names the turn to another service after a failure', () =>
		assert.deepEqual(chipsOf([madeCall('/a', 0, { ...FAILS, service: 'B & C' }), madeCall('/b', 20)]), [
			'',
			'↻Other service after B &amp; C failed',
		]));
});

describe('explainBehaviours', () => {
	it('explains the chips that are there, and no others', () => {
		assert.deepEqual(explainBehaviours(readCalls([madeCall('/a', 0)])), []);
		assert.deepEqual(explainBehaviours(readCalls([madeCall('/a', 0, FAILS), madeCall('/a', 20)])), [
			'Retry: the same call again, after a failure.',
		]);
	});
});
