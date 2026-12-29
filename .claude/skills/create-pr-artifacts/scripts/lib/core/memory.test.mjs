import assert from 'node:assert/strict';
import { totalmem } from 'node:os';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EXIT } from './cli-error.mjs';
import { readMemory, watchMemory } from './memory.mjs';

const GB = 2 ** 30;

/** Watches made-up readings, whose values a test changes while the watch runs. */
async function watchMadeUp(first) {
	const reading = { total: 16 * GB, available: 12 * GB, isCritical: false, ...first };
	const watch = await watchMemory({ read: async () => ({ ...reading }), measure: async () => 5, everyMs: 5 });

	return { reading, watch };
}

describe('watchMemory', () => {
	it('lets work start while there is enough memory, and two things at once while there is plenty', async () => {
		const { reading, watch } = await watchMadeUp();

		try {
			watch.require();
			assert.equal(watch.hasPlenty(), true);

			reading.available = 3 * GB;
			await sleep(40);
			watch.require();
			assert.equal(watch.hasPlenty(), false);
		} finally {
			watch.end();
		}
	});

	it('starts nothing with too little memory, and says how much there is', async () => {
		const { watch } = await watchMadeUp({ available: 1.5 * GB });

		watch.end();
		assert.throws(watch.require, {
			exitCode: EXIT.lowMemory,
			message: 'it was not started, because only 1.5 GB of memory is free and it needs 2.0 GB',
		});
		assert.equal(watch.reason(), null, 'what already runs may go on');
	});

	it('asks for less on a small computer', async () => {
		const { watch } = await watchMadeUp({ total: 4 * GB, available: 1.5 * GB });

		watch.end();
		watch.require();
	});

	it('stops the work once when memory runs low, and starts nothing after that', async () => {
		const { reading, watch } = await watchMadeUp();
		let stopped = 0;

		watch.onLow(() => (stopped += 1));
		reading.available = 0.9 * GB;
		await sleep(40);
		reading.available = 12 * GB;
		await sleep(20);
		watch.end();

		assert.equal(stopped, 1);
		assert.match(watch.reason(), /stopped to protect this computer, because only 0\.9 GB of memory is free/);
		assert.throws(watch.require, /stopped to protect/);
		watch.onLow(() => (stopped += 1));
		assert.equal(stopped, 2, 'what starts too late is stopped as well');
	});

	it('believes the system when that reports that memory runs out', async () => {
		const { reading, watch } = await watchMadeUp();

		reading.isCritical = true;
		await sleep(40);
		watch.end();
		assert.match(watch.reason(), /the system reports that memory is running out/);
	});

	it('stops the work when memory cannot be read any more', async () => {
		let reads = 0;
		const watch = await watchMemory({
			read: async () => {
				reads += 1;

				if (reads > 2) {
					throw new Error('spawn EAGAIN');
				}

				return { total: 16 * GB, available: 12 * GB, isCritical: false };
			},
			measure: async () => null,
			everyMs: 5,
		});

		await sleep(40);
		watch.end();
		assert.match(watch.reason(), /could not be read: spawn EAGAIN/);
	});

	it('returns the most that was used, and reads nothing after the end', async () => {
		const used = [3, 9, 4];
		let reads = 0;
		const watch = await watchMemory({
			read: async () => ({ total: 16 * GB, available: 12 * GB, isCritical: false }),
			measure: async () => used[reads++] ?? 1,
			everyMs: 5,
		});

		await sleep(60);
		assert.equal(watch.end().peak, 9);

		const atEnd = reads;

		await sleep(30);
		assert.ok(reads <= atEnd + 1, 'one reading can still be under way');
	});
});

describe('readMemory', () => {
	it('reads this computer', async () => {
		const { available, total, isCritical } = await readMemory();

		assert.ok(available > 0 && available <= total && total <= totalmem());
		assert.equal(typeof isCritical, 'boolean');
	});
});
