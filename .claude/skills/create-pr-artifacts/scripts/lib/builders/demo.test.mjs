import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { USE, startExample, writes } from '../../test-support/example-site.mjs';
import { buildDemo, frameTimes } from './demo.mjs';

let live;

let stop;

before(async () => {
	({ live, stop } = await startExample());
});

after(() => stop());

/** Builds a demo of some scenes. */
const demoOf = (scenes, more = {}) => buildDemo(live, { title: 'Menu', summary: 'It opens.', scenes, ...more });

describe('frameTimes', () => {
	it('shows the start, the middle and the end of every scene, and more of a single one', () => {
		const four = frameTimes([4, 8, 12, 16]);

		assert.equal(four.length, 12);
		assert.deepEqual(
			[0, 4, 8, 12].map((start) => four.filter((time) => time > start && time < start + 4).length),
			[3, 3, 3, 3],
		);
		assert.equal(frameTimes([10]).length, 8);
	});
});

describe('buildDemo', () => {
	it('shows how to start it, what it does and what comes out, in one video', async () => {
		for (const side of ['base', 'head']) {
			const file = join(live.run.dir, side, 'make.mjs');

			writeFileSync(
				file,
				`#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
const page = await fetch(process.argv[2]);
writeFileSync('made.html', '<button style="width:300px;height:90px" onclick="this.textContent += 1">' + page.status + readFileSync(process.argv[3]) + '</button>');
process.exit(process.env.PLAYWRIGHT_BROWSERS_PATH ? 0 : 1);`,
				{ mode: 0o755 },
			);
		}

		const { markdown, video, review } = await demoOf(
			[
				{ kind: 'text', title: 'Ask for it', text: '/menu 7' },
				{ kind: 'cli', title: 'Make it', command: './make.mjs {url} demo/name.txt' },
				{ kind: 'file', title: 'Read it', file: 'made.html', steps: USE },
				{
					kind: 'ui',
					title: 'Open it',
					path: '/',
					steps: [{ action: 'store', value: 'seen=1' }, ...USE],
				},
			],
			{
				madeUp: 'The name is made up',
				files: [{ path: 'demo/name.txt', text: 'Ada' }],
				prepare: ['node --version'],
			},
		);

		assert.match(markdown, /1\. Ask for it: the card shows `\/menu 7`\./);
		assert.match(
			markdown,
			/2\. Make it: `\.\/make\.mjs http:\/\/localhost:\d+ demo\/name\.txt` exits with code 0\./,
		);
		assert.match(
			markdown,
			/3\. Read it: opens `made\.html`, then `click button`, then `click button`, then `click button`\./,
		);
		assert.match(
			markdown,
			/4\. Open it: opens the page `\/`, then `click button`, then `click button`, then `click button`\./,
		);
		assert.match(markdown, /made-up saved data \(`seen`\)/);
		assert.match(markdown, /not part of this pull request[\s\S]*<summary>demo\/name\.txt<\/summary>/);
		assert.match(markdown, /- The name is made up\.\n/);
		assert.match(markdown, /## To repeat this demo[\s\S]*- Run `node --version` before the first scene\./);
		assert.ok(readFileSync(video).length > 1000);
		assert.ok(readFileSync(review).length > 1000);
		assert.deepEqual(readdirSync(join(live.run.dir, 'head')).toSorted(), ['index.html', 'make.mjs']);
	});

	it('leaves out nothing it shortens, and removes what a command made in a folder that was there', async () => {
		const pieces =
			'let n = 0; const t = setInterval(() => { console.log(n); if (++n === 13) clearInterval(t); }, 800)';
		const folder = join(live.run.dir, 'head', 'out');

		mkdirSync(folder);

		const { markdown } = await demoOf([
			{ kind: 'cli', title: 'Count', command: `node -e "${pieces}"` },
			{ kind: 'cli', title: 'Make', command: writes('out/a.txt', 'a') },
		]);

		assert.match(markdown, /took 1\d seconds, and the video shortens the wait/);
		assert.deepEqual(readdirSync(folder), []);
		rmSync(folder, { recursive: true });
	});

	it('says on which side the code before the pull request plays', async () => {
		const { markdown } = await demoOf([{ kind: 'ui', title: 'Open it', path: '/', steps: USE }], { compare: true });

		assert.match(markdown, /Before \(`a{7}`\) is on the left/);
	});

	it('refuses a page that nothing is done with, however short its scene is', async () => {
		await assert.rejects(
			demoOf([
				{ kind: 'ui', title: 'Use it', path: '/', steps: USE },
				{ kind: 'ui', title: 'Look', path: '/', steps: [] },
			]),
			/nothing on the page changes in "Look"\. Add steps there/,
		);
	});

	it('refuses a slideshow, and says at which seconds nothing changes', async () => {
		const hover = { action: 'hover', selector: 'button' };

		await assert.rejects(
			demoOf([{ kind: 'ui', title: 'Look', path: '/', steps: [USE[0], hover, hover, hover, hover, USE[0]] }]),
			/nothing on the page changes for \d+% of the demo \(seconds [\d., to]+\).*Its scenes take \d+ seconds/,
		);
	});
});
