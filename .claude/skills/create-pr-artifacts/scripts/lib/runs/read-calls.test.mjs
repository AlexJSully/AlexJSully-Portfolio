import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { madeCall as call } from '../../test-support/calls.mjs';
import { addUp, compareCalls, fingerprintOf, readCalls } from './read-calls.mjs';

describe('reading calls', () => {
	it('starts the clock at the first call, whatever the order of the list', () => {
		assert.deepEqual(
			readCalls([call('/b', 130), call('/a', 100)]).map(({ path, start, end, number }) => [
				path,
				start,
				end,
				number,
			]),
			[
				['/a', 0, 10, 1],
				['/b', 30, 40, 2],
			],
		);
	});

	it('counts attempts after a failure, with the wait before each', () => {
		const calls = readCalls([
			call('/a', 0, { status: 503 }),
			call('/a', 110, { status: 0, ended: 'dropped' }),
			call('/a', 320),
			call('/a', 340),
		]);

		assert.deepEqual(
			calls.map(({ retry, follows, waitedMs, isAgain }) => [retry, follows, waitedMs, isAgain]),
			[
				[0, null, 0, false],
				[1, 0, 100, false],
				[2, 1, 200, false],
				[0, null, 0, true],
			],
		);
		assert.deepEqual(addUp(calls), {
			calls: 4,
			retries: 2,
			again: 1,
			failed: 2,
			atOnce: 1,
			waitedMs: 300,
			bytesSent: 0,
		});
	});

	it('does not call a refused call failed, nor one that sends something else a new attempt', () => {
		const calls = readCalls([call('/a', 0, { status: 404 }), call('/a', 20), call('/a', 40, { content: 'x' })]);

		assert.deepEqual(
			calls.map(({ retry, isAgain, isFailed }) => [retry, isAgain, isFailed]),
			[
				[0, false, false],
				[0, true, false],
				[0, false, false],
			],
		);
	});

	it('names the service that a caller turns away from, once its failed call is not retried', () => {
		const other = { service: 'Other' };
		const failed = call('/a', 0, { status: 503 });
		const leftBy = (calls) => readCalls(calls).map(({ leaves }) => leaves);

		assert.deepEqual(leftBy([failed, call('/b', 20, other), call('/c', 40, other)]), [null, failed.service, null]);
		assert.deepEqual(leftBy([failed, call('/b', 20, other), call('/a', 40)]), [null, null, null]);
		assert.deepEqual(leftBy([failed, call('/b', 20), call('/c', 40, other)]), [null, null, null]);
		assert.deepEqual(leftBy([call('/b', 0, other), failed, call('/c', 40, other)]), [null, null, null]);
	});

	it('counts how many calls are open at once', () => {
		assert.equal(addUp(readCalls([call('/a', 0), call('/b', 5), call('/c', 9), call('/d', 30)])).atOnce, 3);
		assert.equal(addUp([]).atOnce, 0);
	});

	it('takes a moment of work before a new attempt for no pause', () => {
		const calls = readCalls([call('/a', 0, { status: 503 }), call('/a', 14)]);

		assert.deepEqual([calls[1].retry, calls[1].waitedMs], [1, 0]);
	});

	it('comes to the same however long and large the answers are', () => {
		const chain = (ms, bytesReceived) =>
			readCalls([0, 1].map((at) => call(`/${at}`, at * ms, { end: (at + 1) * ms, bytesReceived })));

		assert.deepEqual(addUp(chain(10, 1)), addUp(chain(900, 5000)));
	});
});

describe('comparing calls', () => {
	const changes = (base, head) => {
		const read = (paths) => readCalls(paths.map((path, index) => call(path, index * 20)));
		const { base: older, head: newer } = compareCalls(read(base), read(head));

		return [older, newer].map((list) => list.map(({ change }) => change).join(' '));
	};

	it('tells calls that go, come and move from those that stay', () => {
		assert.deepEqual(changes(['/a', '/b'], ['/a', '/b']), ['same same', 'same same']);
		assert.deepEqual(changes(['/a', '/x'], ['/a', '/y', '/a']), ['same only', 'same only only']);
		assert.deepEqual(changes(['/a', '/b', '/c'], ['/b', '/c', '/a']), ['moved same same', 'same same moved']);
		assert.deepEqual(changes([], ['/a']), ['', 'only']);
	});

	it('pairs a call with the one that sends something else', () => {
		const result = compareCalls(readCalls([call('/a', 0)]), readCalls([call('/a', 0, { content: 'x' })]));

		assert.deepEqual(result.head, [{ change: 'same', partner: 0 }]);
	});

	it('identifies a run without its times', () => {
		const of = (...calls) => fingerprintOf(readCalls(calls));

		assert.equal(of(call('/a', 0), call('/b', 1)), of(call('/b', 5), call('/a', 9)));
		assert.notEqual(of(call('/a', 0)), of(call('/a', 0, { status: 500 })));
	});
});
