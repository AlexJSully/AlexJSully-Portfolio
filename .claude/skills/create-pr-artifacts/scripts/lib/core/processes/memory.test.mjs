import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EXIT } from '../cli-error.mjs';
import { countReusable, readFileCache, readMemory, watchMemory } from './memory.mjs';

const GB = 2 ** 30;

/** Watches synthetic readings, whose values a test changes while the watch runs. */
async function watchSynthetic(first) {
	const reading = { total: 16 * GB, available: 12 * GB, isCritical: false, ...first };
	const watch = await watchMemory({ read: async () => ({ ...reading }), measure: async () => 5, everyMs: 5 });

	return { reading, watch };
}

describe('readFileCache', () => {
	it('reads the group of this process, or the root where a container sees that as its own', () => {
		const root = mkdtempSync(join(tmpdir(), 'memory-'));
		const own = join(root, 'own');

		try {
			writeFileSync(join(root, 'memory.stat'), 'file 900\ninactive_file 700\nactive_file 200\n');
			mkdirSync(join(root, 'build.slice'));
			writeFileSync(join(root, 'build.slice', 'memory.stat'), 'anon 5\ninactive_file 30\n');

			const read = (line) => {
				writeFileSync(own, line);

				return readFileCache({ own, root });
			};

			assert.deepEqual(['0::/\n', '0::/build.slice\n', '0::/docker/1a\n'].map(read), [700, 30, 700]);
			assert.equal(readFileCache({ own: join(root, 'none'), root }), 0);
		} finally {
			rmSync(root, { recursive: true });
		}
	});
});

describe('watchMemory', () => {
	it('lets work start while there is enough memory, and two things at once while there is plenty', async () => {
		const { reading, watch } = await watchSynthetic();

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
		const { watch } = await watchSynthetic({ available: 1.5 * GB });

		watch.end();
		assert.throws(watch.require, {
			exitCode: EXIT.lowMemory,
			message: 'it was not started, because only 1.5 GB of memory is free and it needs 2.0 GB',
		});
		assert.equal(watch.reason(), null, 'what already runs may go on');
	});

	it('asks for less on a small computer', async () => {
		const { watch } = await watchSynthetic({ total: 4 * GB, available: 1.5 * GB });

		watch.end();
		watch.require();
	});

	it('stops the work once when memory runs low, and starts nothing after that', async () => {
		const { reading, watch } = await watchSynthetic();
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
		const { reading, watch } = await watchSynthetic();

		reading.isCritical = true;
		await sleep(40);
		watch.end();
		assert.match(watch.reason(), /the system reports that memory is running out/);
	});

	it('goes on after a reading that failed once, and says that it did', async () => {
		const reports = [];
		let reads = 0;
		const watch = await watchMemory({
			read: async () => {
				reads += 1;

				if (reads % 3 === 0) {
					throw new Error('spawn EAGAIN');
				}

				return { total: 16 * GB, available: 12 * GB, isCritical: false };
			},
			measure: async () => null,
			everyMs: 5,
			report: (line) => reports.push(line),
		});

		await sleep(60);
		watch.end();
		assert.ok(reads > 6);
		assert.equal(watch.reason(), null);
		assert.equal(reports[0], 'Memory could not be read, 1 of 3 times in a row: spawn EAGAIN');
	});

	it('takes no notice of a reading that was under way at the end', async () => {
		let fail;
		let reads = 0;
		const watch = await watchMemory({
			read: () => {
				reads += 1;

				return reads > 2
					? new Promise((_, reject) => {
							fail = () => reject(new Error('killed'));
						})
					: Promise.resolve({ total: 16 * GB, available: 12 * GB, isCritical: false });
			},
			measure: async () => null,
			everyMs: 1,
			report: assert.fail,
		});

		await sleep(20);
		watch.end();
		fail();
		await sleep(5);
		assert.equal(watch.reason(), null);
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
		assert.deepEqual(watch.end(), { peak: 9, available: 12 * GB });

		const atEnd = reads;

		await sleep(30);
		assert.ok(reads <= atEnd + 1, 'one reading can still be under way');
	});
});

describe('countReusable', () => {
	const PRINTED = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                4590.
Pages active:                            431021.
Pages inactive:                          330000.
Pages speculative:                       100410.
Pages throttled:                              0.
Pages wired down:                        180000.
Pages purgeable:                           5000.
"Translation faults":                 900000000.
Pages occupied by compressor:            400000.
`;

	it('counts every kind of page that macOS gives to a program that asks for memory', () => {
		assert.equal(countReusable(PRINTED), (4590 + 330000 + 100410 + 5000) * 16384);
	});

	it('refuses output without one of the counts', () => {
		assert.throws(() => countReusable(PRINTED.replace('Pages inactive', 'Pages idle')), /Pages inactive/);
	});
});

describe('readMemory', () => {
	it('reads this computer', async () => {
		const { available, total, isCritical } = await readMemory();

		assert.ok(available > 0 && available <= total && total <= totalmem());
		assert.equal(typeof isCritical, 'boolean');
	});
});
