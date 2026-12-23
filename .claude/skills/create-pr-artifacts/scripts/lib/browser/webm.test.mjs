import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toWebm } from './webm.mjs';

const frame = (at, key) => ({ at, key, data: Buffer.from([1, 2, 3]) });

describe('toWebm', () => {
	const file = toWebm([frame(0, true), frame(33, false), frame(2000, true)], { width: 1280, height: 800, ms: 2500 });

	it('starts as every WebM does, and names the codec and the size', () => {
		assert.deepEqual([...file.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);
		assert.ok(file.includes('webm') && file.includes('V_VP8'));
		assert.ok(file.includes(Buffer.from([0x05, 0x00])) && file.includes(Buffer.from([0x03, 0x20])));
	});

	it('indexes each group of frames by its place in the segment', () => {
		const marker = Buffer.from([0x1f, 0x43, 0xb6, 0x75]);
		const segment = file.indexOf(Buffer.from([0x18, 0x53, 0x80, 0x67])) + 4 + 8;
		const clusters = [file.indexOf(marker), file.lastIndexOf(marker)];
		const places = [];

		for (
			let at = file.indexOf(Buffer.from([0xf1, 0x01]));
			at !== -1;
			at = file.indexOf(Buffer.from([0xf1, 0x01]), at + 1)
		) {
			places.push(Number(file.readBigUInt64BE(at + 9)));
		}

		assert.notEqual(clusters[0], clusters[1]);
		assert.deepEqual(
			places,
			clusters.map((at) => at - segment),
		);
	});
});
