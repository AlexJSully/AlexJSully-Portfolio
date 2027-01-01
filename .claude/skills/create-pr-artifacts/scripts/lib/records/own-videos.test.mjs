import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { isOwnVideo } from './own-videos.mjs';

describe('isOwnVideo', () => {
	const folder = mkdtempSync(join(tmpdir(), 'videos-'));
	const media = join(folder, 'create-pr-artifacts-o-r-7-a', 'media');

	after(() => rmSync(folder, { recursive: true }));

	it('knows a recording of any run by what it holds, and no other video', () => {
		const copy = join(folder, 'renamed.mp4');
		const alike = join(folder, 'alike.mp4');

		mkdirSync(media, { recursive: true });
		writeFileSync(join(media, 'demo.webm'), 'recorded');
		writeFileSync(copy, 'recorded');
		writeFileSync(alike, 'elsewher');

		assert.equal(isOwnVideo(copy, folder), true);
		assert.equal(isOwnVideo(alike, folder), false);
	});
});
