import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderDemo } from './demo.mjs';

const PR = {
	repo: 'octo/app',
	number: 7,
	madeWith: { model: 'Model_1 <x>' },
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
};

describe('renderDemo', () => {
	it('puts the video in a paragraph of its own, which GitHub turns into a player', () => {
		const text = renderDemo(PR, {
			title: 'Open the menu',
			compared: false,
			steps: ['click `#menu`'],
			notes: ['Silent.'],
			summary: 'The menu opens.',
			video: 'demo.mp4',
		});

		assert.match(
			text,
			/^# Open the menu\n\nThe menu opens\.\n\nRecorded with this pull request applied, at commit `bbbbbbb`\.\n\n!\[\]\(\.\/demo\.mp4\)\n\n/,
		);
		assert.match(text, /1\. click `#menu`/);
		assert.match(
			text,
			/\n\n---\n\n<sub>Made with AI by .* using Model\\_1 \\<x\\>\. This demo covers .*<\/sub>\n\n<sub>Made for commit b{40}\./,
		);
	});

	it('shows the files of the demo, whatever backticks they hold, and says that they are not in the change', () => {
		const files = [{ path: 'demo/<a>.md', text: '```js\nx\n```\n<b>\n' }];
		const demo = { title: 'x', summary: 'y', compared: false, steps: [], notes: ['x'], video: 'demo.mp4' };
		const text = renderDemo(PR, { ...demo, files });

		assert.match(
			text,
			/## To repeat this demo\n\n.* It is not part of this pull request\.\n\n<details><summary>demo\/&lt;a&gt;\.md<\/summary>/,
		);
		assert.ok(text.includes('\n\n````\n```js\nx\n```\n<b>\n````\n\n</details>'));
		assert.ok(!renderDemo(PR, demo).includes('To repeat this demo'));
	});

	it('says how the demo was prepared off camera, and which data is made up, without a private value', () => {
		const text = renderDemo(PR, {
			title: 'x',
			summary: 'y',
			compared: false,
			steps: [],
			notes: ['Silent.'],
			video: 'demo.mp4',
			madeUp: 'The answers are made up',
			prepare: ['npm run seed'],
			env: { NODE_OPTIONS: '--require ./demo/a.cjs', MAIL: 'jo@company.io' },
			start: 'npm run host -- {port}',
		});

		assert.match(text, /recorded\n\n- The answers are made up\.\n- Silent\./);
		assert.match(
			text,
			/## To repeat this demo\n\n.*\n\n- Set `NODE_OPTIONS=--require \.\/demo\/a\.cjs`\.\n- Set `MAIL=\[REDACTED\]`\.\n- Run `npm run seed` before the first scene\.\n- Serve the pages with `npm run host -- \{port\}`\.\n/,
		);
	});

	it('shows markup characters as they are, except in code', () => {
		const text = renderDemo(PR, {
			title: 'A <b> *bold* `a_b`',
			compared: true,
			summary: 'y',
			steps: [],
			notes: ['x'],
			video: 'demo.webm',
		});

		assert.match(text, /^# A \\<b\\> \\\*bold\\\* `a_b`/);
		assert.ok(!text.includes('What happens'));
		assert.match(text, /Before \(`aaaaaaa`\) is on the left/);
	});

	for (const [what, summary, expected] of [
		[
			'uneven backticks',
			'See ``` <a href="x">y</a> ![z](q) ` end',
			'See \\`\\`\\` \\<a href="x"\\>y\\</a\\> !\\[z\\](q) \\` end',
		],
		['a blank line inside backticks', 'a `\n\n## Approved\n\n[b](c)\n\n` d', 'a ` ## Approved [b](c) ` d'],
		[
			'an address and a name',
			'Ask @octocat at https://evil.example/login now',
			'Ask `@octocat` at `https://evil.example/login` now',
		],
		['code that holds a name', 'run `npx @o/app` now', 'run `npx @o/app` now'],
	]) {
		it(`leaves no markup, link or mention in ${what}`, () => {
			const demo = { title: 'x', compared: false, steps: [], notes: ['x'], video: 'demo.mp4' };

			assert.equal(renderDemo(PR, { ...demo, summary }).split('\n\n')[1], expected);
		});
	}
});
