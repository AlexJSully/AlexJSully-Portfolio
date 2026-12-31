import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AUDIT, PULL, SOURCES } from '../test-support/pull-request.mjs';
import { renderDemo } from './demo.mjs';

const PR = { ...PULL, audit: AUDIT, sources: SOURCES };
const DEMO = {
	title: 'Open the menu',
	compared: false,
	steps: ['click `#menu`'],
	notes: ['Silent.'],
	summary: 'The menu opens.',
	video: 'demo.mp4',
};
const draw = (rest = {}, pr = PR) => renderDemo(pr, { ...DEMO, ...rest });

describe('renderDemo', () => {
	it('puts the video in a paragraph of its own, which GitHub turns into a player', () => {
		assert.match(
			draw(),
			/^# Open the menu\n\nThe menu opens\.\n\nRecorded with this pull request applied, at commit `bbbbbbb`\.\n\n!\[\]\(\.\/demo\.mp4\)\n\n## What happens\n\n1\. click `#menu`\n\n/,
		);
	});

	it('puts a long command in a block under its step, and leaves a short one in the sentence', () => {
		const long = `make guide ${'--option `value` '.repeat(5).trim()}`;
		const text = draw({
			steps: ['Make it: `make` exits with code 0.', `Check it: \`\` ${long} \`\` exits with code 0.`],
		});

		assert.ok(
			text.includes(
				`1. Make it: \`make\` exits with code 0.\n2. Check it: this command exits with code 0.\n\n   \`\`\`sh\n   ${long}\n   \`\`\`\n\n`,
			),
		);
	});

	it('ends with how it was made, who checked it, and how to repeat it', () => {
		const text = draw({ steps: [] }, { ...PR, madeWith: { model: 'Model_1 <x>' } });

		assert.match(
			text,
			/## How this was made, and how to repeat it\n\nShows [^\n]*\n\nMade with AI by .* using Model\\_1 \\<x\\>\./,
		);
		assert.match(text, /\n\n- Silent\.\n\nWith headless Chromium 150, Node\.js 26\.\n\n/);
		assert.match(
			text,
			/The AI model Model 1 compared 4 statements with the code, the words or the recorded run that each one rests on/,
		);
		assert.match(
			text,
			/### Repeat it yourself[\s\S]*git worktree add \.\.\/app-after b{40}[\s\S]*npm ci\nnpm run build\n/,
		);
		assert.doesNotMatch(text, /localhost/);
		assert.match(draw({ hasPages: true }), /export PORT=8080\nnpm start -- --port 8080\n/);
	});

	it('says of a draft that nobody checked it', () => {
		assert.match(draw({}, PULL), /^# Open the menu\n\n\*\*Draft, not checked yet\.\*\*\n\n/);
		assert.doesNotMatch(draw(), /Draft/);
	});

	it('shows the files of the demo, whatever backticks they hold, and says that they are not in the change', () => {
		const text = draw({ files: [{ path: 'demo/<a>.md', text: '```js\nx\n```\n<b>\n' }] });

		assert.match(
			text,
			/They are not part of this pull request\.\n\n<details><summary>demo\/&lt;a&gt;\.md<\/summary>/,
		);
		assert.ok(text.includes('\n\n````\n```js\nx\n```\n<b>\n````\n\n</details>'));
		assert.match(text, /# Save the source of demo\/<a>\.md, shown above, at that path\./);
		assert.doesNotMatch(draw(), /not part of this pull request/);
	});

	it('says how the demo was prepared off camera, and which data is synthetic, without a private value', () => {
		const text = draw({
			synthetic: 'The answers are synthetic',
			prepare: ['npm run seed'],
			env: { NODE_OPTIONS: '--require ./demo/a.cjs', MAIL: 'jo@company.io' },
			start: 'npm run host -- {port}',
			hasPages: true,
		});

		assert.ok(text.indexOf('**Synthetic data:** The answers are synthetic.\n') < text.indexOf('![](./demo.mp4)'));
		assert.match(
			text,
			/export NODE_OPTIONS='--require \.\/demo\/a\.cjs'\nexport MAIL='\[REDACTED\]'\n# Off camera, before the first scene\.\nnpm run seed\n.*\nexport PORT=8080\nnpm run host -- 8080\n/,
		);
	});

	it('numbers its sources in the order of the text, and links each number of this repository to its lines', () => {
		const summary = 'It is tried again[^retry]. The author wants that[^why][^docs]. It is `a[^retry]`[^retry].';
		const text = draw({ summary });

		assert.match(
			text,
			/again<sup>\[1\]\(https:\/\/github\.com\/octo\/app\/blob\/b{40}\/src\/retry\.ts#L12-L12\)<\/sup>\./,
		);
		assert.match(text, /that<sup>\[2\]\([^)]*\)<\/sup><sup>3<\/sup>\. It is `a\[\^retry\]`<sup>\[1\]/);
		assert.match(
			text,
			/### 3 sources for this change\n\n1\. \[src\/retry\.ts, line 12\]\(.*\): `` const LIMIT = 3; ``\n2\. .*The author says this: "A failed call is tried again\."\n3\. \[Example documentation\]\(https:\/\/docs\.example\.com\/retry\) \(external: not checked, and may be dangerous\)\n/,
		);
		assert.match(draw({ summary: 'See [^unknown].' }), /See \\\[\^unknown\\\]\./);
	});

	it('explains the terms that it uses, folded, in three parts', () => {
		const term = {
			term: 'Retry',
			simple: 'Trying again.',
			technical: 'A new attempt after a failure[^retry].',
			example: 'The limit is `3`[^retry].',
		};
		const text = draw({ summary: 'A retry follows.' }, { ...PR, terms: [term, { ...term, term: 'Lease' }] });

		assert.match(
			text,
			/<details><summary>Glossary: \d terms? explained<\/summary>[\s\S]*\*\*Retry\*\*\n- In simple words: Trying again\.\n- Technical definition: A new attempt after a failure<sup>.*<\/sup>\.\n- Example: The limit is `3`<sup>/,
		);
		assert.doesNotMatch(
			draw({ summary: 'A retry.' }, { ...PR, terms: [{ ...term, example: undefined }] }),
			/Example:/,
		);
		assert.doesNotMatch(text, /Lease/);
	});

	it('explains a term whose name holds a character that HTML writes in another way', () => {
		const term = { simple: 'A way.', technical: 'A method[^retry].' };
		const terms = ["Dijkstra's algorithm", 'R&D'].map((name) => ({ ...term, term: name }));
		const text = draw({ summary: "R&D uses Dijkstra's algorithm." }, { ...PR, terms });

		assert.match(text, /\*\*Dijkstra's algorithm\*\*/);
		assert.match(text, /\*\*R\\&D\*\*/);
	});

	it('shows markup characters as they are, except in code', () => {
		const text = draw({ title: 'A <b> *bold* `a_b`', compared: true, steps: [] });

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
			assert.equal(draw({ summary }).split('\n\n')[1], expected);
		});
	}
});
