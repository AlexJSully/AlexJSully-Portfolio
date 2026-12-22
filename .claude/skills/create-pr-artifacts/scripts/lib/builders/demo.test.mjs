import assert from 'node:assert/strict';
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { USE, startExample } from '../../test-support/example-site.mjs';
import { buildDemo, frameTimes } from './demo.mjs';

let live;

let stop;

before(async () => {
	({ live, stop } = await startExample());
});

after(() => stop());

/** Builds a demo of some scenes. */
const demoOf = (scenes, more = {}) => buildDemo(live, { title: 'Menu', summary: 'It opens.', scenes, ...more });

/** Returns a command that writes a file. */
const writes = (file, text) => `node -e "require('fs').writeFileSync('${file}', '${text}'); console.log('made')"`;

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
		const { markdown, video, review } = await demoOf(
			[
				{ kind: 'text', title: 'Ask for it', text: '/menu 7' },
				{ kind: 'cli', title: 'Make it', command: './demo/make.mjs {url}' },
				{ kind: 'file', title: 'Read it', file: 'made.html', steps: USE },
				{
					kind: 'ui',
					title: 'Open it',
					path: '/',
					steps: [{ action: 'store', value: 'seen=1' }, ...USE],
				},
			],
			{
				files: [
					{
						path: 'demo/make.mjs',
						text: `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
const page = await fetch(process.argv[2]);
writeFileSync('made.html', '<button style="width:300px;height:90px" onclick="this.textContent += 1">' + page.status + '</button>');
console.log(process.env.PLAYWRIGHT_BROWSERS_PATH ? 'has a browser' : 'has none');`,
					},
				],
			},
		);

		assert.match(markdown, /1\. Ask for it: the card shows `\/menu 7`\./);
		assert.match(markdown, /2\. Make it: `\.\/demo\/make\.mjs http:\/\/localhost:\d+` exits with code 0\./);
		assert.match(
			markdown,
			/3\. Read it: opens `made\.html`, then `click button`, then `click button`, then `click button`\./,
		);
		assert.match(
			markdown,
			/4\. Open it: opens the page `\/`, then `click button`, then `click button`, then `click button`\./,
		);
		assert.match(markdown, /made-up saved data \(`seen`\)/);
		assert.match(markdown, /not part of this pull request[\s\S]*<summary>demo\/make\.mjs<\/summary>/);
		assert.ok(readFileSync(video).length > 1000);
		assert.ok(readFileSync(review).length > 1000);
		assert.equal(existsSync(join(live.run.dir, 'head', 'demo')), false);
	});

	it('refuses a demo in which every command fails, as when a tool only says what it needs', async () => {
		await assert.rejects(
			demoOf([{ kind: 'cli', title: 'x', command: 'node --version; node -e "process.exit(5)"' }]),
			/no command of the demo succeeded: .* exited with code 5\. Show the change doing its work/,
		);
	});

	for (const [what, command, file, message] of [
		['that nothing made', 'node -v', 'gone.html', /no command of the demo made `gone\.html`/],
		['that was there before', 'node -v', 'index.html', /`index\.html` was there before the demo/],
		[
			'with a private value',
			writes('key.html', `ghp_${'a'.repeat(36)}`),
			'key.html',
			/`key\.html` contains a GitHub token/,
		],
		['of an unknown kind', writes('a.bin', String.raw`\0`), 'a.bin', /not a web page, a picture or text/],
	]) {
		it(`refuses a file ${what}`, () =>
			assert.rejects(
				demoOf([
					{ kind: 'cli', title: 'x', command },
					{ kind: 'file', title: 'y', file },
				]),
				message,
			));
	}

	it('repeats what a failed command printed when its file is missing', () =>
		assert.rejects(
			demoOf([
				{ kind: 'cli', title: 'x', command: `node -e "console.log('no such item'); process.exit(3)"` },
				{ kind: 'file', title: 'y', file: 'gone.html' },
			]),
			/made `gone\.html` in the application's folder\. `node -e .*` exited with code 3 and printed:\nno such item/,
		));

	it('follows no link out of the commit', { skip: process.platform === 'win32' }, async () => {
		writeFileSync(join(live.run.dir, 'outside.txt'), 'x');
		symlinkSync(join(live.run.dir, 'outside.txt'), join(live.run.dir, 'head', 'link.txt'));

		await assert.rejects(
			demoOf([
				{ kind: 'cli', title: 'x', command: 'node -v' },
				{ kind: 'file', title: 'y', file: 'link.txt' },
			]),
			/no command of the demo made `link\.txt`/,
		);
	});

	it('runs no script that acts outside this computer', async () => {
		writeFileSync(join(live.run.dir, 'head', 'package.json'), '{"scripts":{"go":"vercel deploy"}}');

		await assert.rejects(
			demoOf([{ kind: 'cli', title: 'x', command: 'npm run go' }]),
			/the script `go` of the head commit acts outside this computer/,
		);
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

	it('shows head alone when base cannot follow the steps', async () => {
		const { markdown } = await demoOf(
			[{ kind: 'ui', title: 'Hover', path: '/', steps: [...USE, { action: 'hover', selector: '#new' }] }],
			{ compare: true },
		);

		assert.match(markdown, /The code before the pull request is not shown, because it could not do `hover #new`/);
		assert.match(markdown, /Recorded with this pull request applied/);
	});

	it('plays both commits side by side when asked to compare', async () => {
		const pages = await demoOf([{ kind: 'ui', title: 'Menu', path: '/', steps: USE }], { compare: true });
		const command = `node -p "require('fs').readFileSync('index.html','utf8').length"`;
		const commands = await demoOf([{ kind: 'cli', title: 'Count', command }], { compare: true });

		assert.match(pages.markdown, /Before \(`a{7}`\) is on the left[\s\S]*1\. `click button`/);
		assert.match(commands.markdown, /exits with code 0 before and 0 after/);
		assert.match(commands.markdown, /replays the output it printed/);
	});
});
