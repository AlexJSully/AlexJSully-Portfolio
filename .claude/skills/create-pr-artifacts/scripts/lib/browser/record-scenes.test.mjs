import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { serveFolder } from '../project/workspace.mjs';
import { openBrowser } from './browser.mjs';
import { recordScenes } from './record-scenes.mjs';

const PICTURE =
	'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="teal"/></svg>';

describe('recordScenes', () => {
	let browser;
	let dir;
	let site;

	before(async () => {
		dir = mkdtempSync(join(tmpdir(), 'scenes-'));
		writeFileSync(
			join(dir, 'index.html'),
			'<button onclick="document.title = localStorage.seen">Go</button><p>jo@company.io</p>',
		);
		browser = await openBrowser();
		assert.ok(browser, 'run `create-pr-artifacts.mjs setup --yes` before these tests');
		site = await serveFolder(dir);
	});

	after(async () => {
		await Promise.all([browser?.close(), site?.stop()]);
		rmSync(dir, { recursive: true, force: true });
	});

	it('plays every kind of scene in one video, and says when each ends', async () => {
		const file = join(dir, 'all.webm');
		const recording = {
			command: 'make',
			status: 0,
			ms: 90_000,
			redacted: [],
			pieces: Array.from({ length: 80 }, (_, index) => ({ at: index * 1100, text: `<line ${index}>\n` })),
		};
		const steps = [
			{ action: 'store', value: 'seen=1' },
			{ action: 'click', selector: 'button' },
		];
		const { seconds, ends, emails } = await recordScenes(
			browser,
			[
				{ kind: 'text', title: 'Type this', text: '/go', note: 'In your agent.' },
				{ kind: 'cli', title: 'It works', recording },
				{ kind: 'page', title: 'A page', url: site.url, steps },
				{ kind: 'picture', title: 'A picture', data: `data:image/svg+xml,${encodeURIComponent(PICTURE)}` },
				{ kind: 'lines', title: 'A text', text: '<b>1</b>' },
			],
			file,
		);

		assert.equal(ends.length, 5);
		assert.deepEqual(
			ends,
			ends.toSorted((a, b) => a - b),
		);
		assert.equal(ends.at(-1), seconds);
		assert.ok(ends[1] - ends[0] > 12 && ends[1] - ends[0] < 20, `the command took ${ends[1] - ends[0]} seconds`);
		assert.ok(emails > 0);
		assert.ok(statSync(file).size > 1000);
	});

	it('names the scene that cannot be shown', async () => {
		const steps = [{ action: 'click', selector: '#gone' }];
		const scenes = [
			{ kind: 'lines', title: 'First', text: 'a' },
			{ kind: 'page', title: 'Second', url: site.url, steps },
		];

		await assert.rejects(
			recordScenes(browser, scenes, join(dir, 'b.webm')),
			/^CliError: scene 2 \("Second"\): head could not do `click #gone`/,
		);
	});
});
