import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { openAll } from './open-all.mjs';

describe('openAll', () => {
	it('returns what opened, in order', async () => {
		const opened = await openAll([
			async () => {
				await sleep(5);

				return { name: 'slow', close: async () => {} };
			},
			async () => ({ name: 'fast', close: async () => {} }),
		]);

		assert.deepEqual(
			opened.map(({ name }) => name),
			['slow', 'fast'],
		);
	});

	it('closes what opened, also after the failure, and then reports that failure', async () => {
		const closed = [];
		const opens = (name, ms) => async () => {
			await sleep(ms);

			return { close: async () => closed.push(name) };
		};
		const fails = async () => {
			throw new Error('no room');
		};

		await assert.rejects(openAll([opens('early', 0), fails, opens('late', 20)]), /no room/);
		assert.deepEqual(closed, ['early', 'late']);
	});
});
