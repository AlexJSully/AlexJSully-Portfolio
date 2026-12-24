import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { USE, startExample } from '../../test-support/example-site.mjs';
import { filmDemo } from './film-demo.mjs';

let live;
let stop;

before(async () => {
	({ live, stop } = await startExample());
});

after(() => stop());

/** Films a demo of some scenes. */
const film = (scenes, more = {}) => filmDemo(live, { scenes, ...more });

/** Returns a command that writes a file. */
const writes = (file, text) => `node -e "require('fs').writeFileSync('${file}', '${text}'); console.log('made')"`;

describe('filmDemo', () => {
	it('refuses a demo in which every command fails, as when a tool only says what it needs', async () => {
		await assert.rejects(
			film([{ kind: 'cli', title: 'x', command: 'node --version; node -e "process.exit(5)"' }]),
			/no command of the demo succeeded: .* exited with code 5\. Show the change doing its work/,
		);
	});

	it('shows head alone when base cannot follow the steps', async () => {
		const { compared, notes } = await film(
			[{ kind: 'ui', title: 'Hover', path: '/', steps: [...USE, { action: 'hover', selector: '#new' }] }],
			{ compare: true },
		);

		assert.match(
			notes.at(-1),
			/The code before the pull request is not shown, because it could not do `hover #new`/,
		);
		assert.equal(compared, false);
	});

	it('leaves the files that a running server writes', async () => {
		const caching = {
			...live,
			urlOf: async (side) => {
				mkdirSync(join(live.run.dir, side, 'cache'), { recursive: true });

				return live.urlOf(side);
			},
		};
		const scenes = [
			{ kind: 'cli', title: 'Make it', command: writes('made.txt', 'x') },
			{ kind: 'ui', title: 'Open it', path: '/', steps: USE },
		];

		await filmDemo(caching, { scenes: scenes.slice(1), compare: true });
		await filmDemo(caching, { scenes });

		const left = ['base/cache', 'head/cache', 'head/made.txt'].map((path) => existsSync(join(live.run.dir, path)));

		assert.deepEqual(left, [true, true, false]);
	});

	it('adds the files of the data to both commits when it compares a page', async () => {
		const use = `<button style="width:300px;height:90px" onclick="fetch('demo/a.txt').then((r) => r.text()).then((text) => { this.textContent += text; this.style.background = 'hsl(' + this.textContent.length * 40 + ' 90% 50%)'; })">Go</button>`;

		for (const side of ['base', 'head']) {
			writeFileSync(join(live.run.dir, side, 'use.html'), use);
		}

		const files = [{ path: 'demo/a.txt', text: 'found' }];
		const steps = [...USE, { action: 'waitFor', selector: 'text=foundfoundfound' }];
		const { compared } = await film([{ kind: 'ui', title: 'Read', path: '/use.html', steps }], {
			files,
			compare: true,
		});

		assert.equal(compared, true);
		assert.equal(existsSync(join(live.run.dir, 'base', 'demo')), false);
	});

	it('compares two pages side by side at the size they are filmed at', async () => {
		const narrow = { base: 'white', head: 'black' };

		for (const [side, colour] of Object.entries(narrow)) {
			writeFileSync(
				join(live.run.dir, side, 'narrow.html'),
				`<style>@media (max-width: 1000px) { p { background: ${colour} } }</style><p style="height:300px"></p><button onclick="this.textContent += '!'">Go</button>`,
			);
		}

		const scene = { kind: 'ui', title: 'Narrow', path: '/narrow.html', steps: USE };
		const shows = { change: 'The box is black in a narrow window.', files: ['narrow.html'] };
		const { proof } = await film([{ ...scene, shows }], { compare: true });

		assert.match(proof.summary, /scene 1 \("Narrow"\) first differs: when it opens/);
	});

	it('refuses to compare a command that does the same on both commits, whatever it leaves behind', async () => {
		const command = `node -e "const fs = require('fs'); console.log(fs.existsSync('once.txt') ? 'already exists' : 'created'); fs.writeFileSync('once.txt', '1')"`;
		const shows = { change: 'The file is made.', files: ['index.html'] };

		await assert.rejects(
			film([{ kind: 'cli', title: 'Make', command, shows }], { compare: true }),
			/scene 1 \("Make"\) is the same on the base commit/,
		);
	});

	it('plays both commits side by side when asked to compare', async () => {
		const pages = await film([{ kind: 'ui', title: 'Menu', path: '/', steps: USE }], { compare: true });
		const command = `node -p "require('fs').readFileSync('index.html','utf8').length"`;
		const commands = await film([{ kind: 'cli', title: 'Count', command }], { compare: true });

		for (const { compared, clips } of [pages, commands]) {
			assert.equal(compared, true);
			assert.deepEqual(
				clips.map((together) => together.length),
				[2],
			);
		}

		assert.equal(pages.steps[0], '`click button`');
		assert.match(commands.steps[0], /exits with code 0 before and 0 after/);
		assert.match(commands.notes[0], /replays the output it printed/);
	});
});
