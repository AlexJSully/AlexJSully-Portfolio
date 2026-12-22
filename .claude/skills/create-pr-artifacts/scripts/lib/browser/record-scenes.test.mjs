import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { serveFolder } from '../project/workspace.mjs';
import { openBrowser } from './browser.mjs';
import { filmScenes } from './record-scenes.mjs';

const PICTURE =
	'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="teal"/></svg>';

describe('filmScenes', () => {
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

	it('films every kind of scene, and types and prints little by little', async () => {
		const recording = {
			command: 'make all',
			status: 0,
			ms: 90_000,
			redacted: [],
			pieces: [{ at: 60_000, text: Array.from({ length: 12 }, (_, line) => `<line ${line}>\n`).join('') }],
		};
		const steps = [
			{ action: 'store', value: 'seen=1' },
			{ action: 'click', selector: 'button' },
		];
		const { clips, emails } = await filmScenes(browser, [
			{ kind: 'text', title: 'Type this', text: '/go now', note: 'In your agent.' },
			{ kind: 'cli', title: 'It works', recording },
			{ kind: 'page', title: 'A page', url: site.url, steps },
			{ kind: 'picture', title: 'A picture', data: `data:image/svg+xml,${encodeURIComponent(PICTURE)}` },
			{ kind: 'lines', title: 'A text', text: '<b>1</b>\n2\n3' },
		]);

		assert.deepEqual(
			clips.map(({ title, follow }) => [title, follow]),
			[
				['Type this', false],
				['It works', false],
				['A page', true],
				['A picture', false],
				['A text', false],
			],
		);
		assert.ok(clips[0].frames.length > 6, `${clips[0].frames.length} pictures of typing`);
		assert.ok(clips[1].frames.length > 15, `${clips[1].frames.length} pictures of a command`);
		assert.ok(clips[1].length < 8000, `${clips[1].length} ms`);
		assert.equal(clips[2].log.steps.length, 1);
		assert.ok(clips[2].log.pointer.every(({ at }) => at > 0 && at < clips[2].length));
		assert.ok(emails > 0);

		for (const { frames } of clips) {
			assert.equal(frames[0].at, 0);
			assert.ok(frames.every(({ at }, index) => index === 0 || at >= frames[index - 1].at));
		}
	});

	it('names the scene that cannot be shown', async () => {
		const steps = [{ action: 'click', selector: '#gone' }];
		const scenes = [
			{ kind: 'lines', title: 'First', text: 'a' },
			{ kind: 'page', title: 'Second', url: site.url, steps },
		];

		await assert.rejects(filmScenes(browser, scenes), (error) => {
			assert.match(error.message, /^scene 2 \("Second"\): head could not do `click #gone`/);
			assert.equal(error.step, 'click #gone');

			return true;
		});
	});
});
