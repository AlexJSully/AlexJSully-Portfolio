import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { serve } from '../../test-support/browser.mjs';
import { commitsOf } from '../../test-support/commits.mjs';
import { USE, startExample, writes } from '../../test-support/example-site.mjs';
import { filmDemo } from './film-demo.mjs';

let live;
let stop;

before(async () => {
	({ live, stop } = await startExample());
});

after(() => stop());

/** Films a demo of some scenes. */
const film = (scenes, more = {}) => filmDemo(live, { scenes, ...more });

describe('filmDemo', () => {
	it('keeps no film of a command that prints what can be about a real person, unless the code has it', async () => {
		const scenes = [{ kind: 'cli', title: 'Look it up', command: `node -p "'Call 555-' + '234-5678'"` }];

		await assert.rejects(film(scenes), ({ message }) => {
			assert.match(message, /^the film of the demo holds a phone number, which the code/);
			assert.doesNotMatch(message, /234-5678/);

			return true;
		});

		await assert.rejects(film(scenes, { compare: true }), /the film of the demo holds a phone number/);

		const commits = commitsOf({ 'base:a.js': '', 'head:a.js': 'call("555-234-5678")' });

		assert.equal((await filmDemo({ ...live, commits }, { scenes })).clips.length, 1);
	});

	it('refuses a demo in which every command fails, as when a tool only says what it needs', async () => {
		await assert.rejects(
			film([{ kind: 'cli', title: 'x', command: 'node --version; node -e "process.exit(5)"' }]),
			/no command of the demo succeeded: .* exited with code 5\. Show the change doing its work/,
		);
	});

	it('shows the input first, then what each commit makes of it, also when that is a refusal', async () => {
		for (const side of ['base', 'head']) {
			writeFileSync(
				join(live.run.dir, side, 'check.cjs'),
				`const text = require('fs').readFileSync(process.argv[2] + '/a.json', 'utf8');
const isRefused = ${side === 'head'} && text.includes('draft');
console.log(isRefused ? 'a.json is a draft' : 'a.json is fine');
process.exit(isRefused ? 1 : 0);`,
			);
		}

		const files = [{ path: 'demo/guide/a.json', text: '{ "status": "draft" }' }];
		const input = {
			kind: 'input',
			title: 'A draft',
			path: 'demo/guide',
			open: [{ file: 'a.json', look: 'draft' }],
		};
		const shows = { covers: ['draft'], change: 'A draft is refused.', files: ['check.cjs'] };
		const use = { kind: 'cli', title: 'Check it', command: 'node check.cjs demo/guide', shows };
		const { clips, steps, notes, proof } = await film([input, use], { files, compare: true });

		assert.deepEqual(
			clips.map((together) => together.map(({ size }) => size.width)),
			[[2420], [960, 960]],
		);
		assert.deepEqual(steps, [
			'A draft: opens `a.json` in `demo/guide`.',
			'`node check.cjs demo/guide` exits with code 0 before and 1 after. Of what it prints, line 1 is "a.json is a draft", and was "a.json is fine".',
		]);
		assert.match(notes[0], /file browser is drawn for this video/);
		assert.match(proof.summary, /^scene 2 \("Check it"\) first differs: /);
	});

	it('names the scene that a page cannot show by its place after the input', async () => {
		const files = [{ path: 'demo/guide/a.json', text: 'draft' }];
		const input = { kind: 'input', title: 'x', path: 'demo/guide', open: [{ file: 'a.json', look: 'draft' }] };
		const page = { kind: 'ui', title: 'Lost', path: '/', steps: [{ action: 'waitFor', selector: '#never' }] };

		await assert.rejects(film([input, page], { files, compare: true }), /^CliError: scene 2 \("Lost"\): /);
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

	it('films pages on the screen of the pull request, and says how large the window is', async () => {
		const screen = (show) => ({ ...live, run: { ...live.run, screen: { show, reason: 'x', isOnly: false } } });
		const scene = { kind: 'ui', title: 'Menu', path: '/', steps: USE };
		const phone = await filmDemo(screen('phone'), { scenes: [scene] });
		const other = await filmDemo(screen('phone'), { scenes: [{ ...scene, size: 'desktop' }] });

		assert.equal(phone.clips[0][0].size.width, 390);
		assert.ok(phone.notes.includes('The window of the page is 390 by 844, as on a phone.'));
		assert.equal(other.clips[0][0].size.width, 1600);
		assert.ok(other.notes.includes('"Menu" is on a desktop, because the change does not show there on a phone.'));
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

	it('counts no difference that comes from filming head alone on a server that saves what a page sends', async () => {
		const start = async () => {
			let saved = 0;

			return serve((request, response) => {
				saved += request.method === 'POST' ? 1 : 0;
				response.setHeader('content-type', 'text/html');
				response.end(
					`<h1>${saved} saved</h1><button style="width:300px;height:90px" onclick="this.textContent += '!'; fetch('/', { method: 'POST' })">Save</button>`,
				);
			});
		};
		const servers = { base: await start(), head: await start() };
		const saving = { ...live, urlOf: async (side) => servers[side].url };
		const shows = { change: 'It saves.', files: ['index.html'] };

		try {
			await assert.rejects(
				filmDemo(saving, { scenes: [{ kind: 'ui', title: 'Save', path: '/', steps: USE, shows }] }),
				/scene 1 \("Save"\) is the same on the base commit/,
			);
		} finally {
			await Promise.all(Object.values(servers).map((server) => server.stop()));
		}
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

	it('plays base before head', async () => {
		for (const [side, left] of Object.entries({ base: 0, head: 400 })) {
			writeFileSync(
				join(live.run.dir, side, 'moved.html'),
				`<button style="position:absolute;left:${left}px;width:300px;height:90px" onclick="this.textContent += '!'">Go</button>`,
			);
		}

		const page = { kind: 'ui', title: 'Moved', path: '/moved.html', steps: USE };
		const command = `node -e "process.exit(process.cwd().endsWith('base') ? 1 : 0)"`;
		const [{ clips }, { steps }] = [
			await film([page], { compare: true }),
			await film([{ kind: 'cli', title: 'Exit', command }], { compare: true }),
		];
		const [before, after] = clips[0].map(({ log }) => log.steps[0].box.x);

		assert.ok(before < after, `${before} is not left of ${after}`);
		assert.match(steps[0], /exits with code 1 before and 0 after/);
	});

	it('says what a command prints on each commit where that is what differs', async () => {
		const shows = { change: 'The report has a fourth row.', files: ['index.html'] };
		const compare = async (program) => {
			const { steps } = await film([{ kind: 'cli', title: 'Report', command: `node -e "${program}"`, shows }], {
				compare: true,
			});

			return steps[0];
		};

		assert.match(
			await compare(`console.log('rows ' + (process.cwd().endsWith('base') ? 3 : 4))`),
			/exits with code 0 both before and after\. Of what it prints, line 1 is "rows 4", and was "rows 3"\.$/,
		);
		assert.match(
			await compare(`process.exit(process.cwd().endsWith('base') ? 1 : 0)`),
			/exits with code 1 before and 0 after\.$/,
		);
	});

	it('prepares each commit off camera and serves the demo with its own command and values', async () => {
		const server = `const { createServer } = require('http');
const { readFileSync } = require('fs');
createServer((request, response) => {
	response.setHeader('content-type', 'text/html');
	response.end('<button style="width:300px;height:90px" onclick="this.textContent += 1">' + process.env.WHO + ' ' + readFileSync('seed.txt', 'utf8') + '</button>');
}).listen(Number(process.argv[2]));`;

		for (const side of ['base', 'head']) {
			writeFileSync(join(live.run.dir, side, 'host.cjs'), server);
		}

		const steps = [{ action: 'waitFor', selector: 'text=Ada seeded' }, ...USE];
		const own = { env: { WHO: 'Ada' }, start: 'node host.cjs {port}', prepare: [writes('seed.txt', 'seeded')] };
		const {
			compared,
			clips,
			steps: told,
		} = await film([{ kind: 'ui', title: 'Menu', path: '/', steps }], {
			...own,
			compare: true,
		});

		assert.equal(compared, true);
		assert.equal(clips[0].length, 2);
		assert.ok(!told.join(' ').includes('seed.txt'));
		assert.ok(!existsSync(join(live.run.dir, 'head', 'seed.txt')));
		assert.deepEqual(live.run.app.env, {});
	});

	it('films head alone on a server that nobody used, and stops each before it removes the files', async () => {
		const told = join(live.run.dir, 'media', 'files-at-stop.txt');
		const server = `const { appendFileSync, existsSync } = require('fs');
let saved = 0;
process.on('SIGTERM', () => {
	appendFileSync(${JSON.stringify(told)}, existsSync('demo/a.txt') + ' ');
	process.exit();
});
require('http').createServer((request, response) => {
	saved += request.method === 'POST' ? 1 : 0;
	response.setHeader('content-type', 'text/html');
	response.end('<h1>' + saved + ' saved</h1><button style="width:300px;height:90px" onclick="this.textContent += 1; fetch(\\'/\\', { method: \\'POST\\' })">Save</button>' + (process.cwd().endsWith('base') ? '' : '<p id="new">New</p>'));
}).listen(Number(process.argv[2]));`;

		for (const side of ['base', 'head']) {
			writeFileSync(join(live.run.dir, side, 'saving.cjs'), server);
		}

		const steps = [{ action: 'waitFor', selector: 'text=0 saved' }, ...USE, { action: 'hover', selector: '#new' }];
		const { compared, notes } = await film([{ kind: 'ui', title: 'Save', path: '/', steps }], {
			files: [{ path: 'demo/a.txt', text: 'x' }],
			start: 'node saving.cjs {port}',
			compare: true,
		});

		assert.equal(compared, false);
		assert.match(notes.at(-1), /because it could not do `hover #new`/);
		assert.match(readFileSync(told, 'utf8'), /^(?:true ){3,}$/);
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

		assert.equal(pages.steps[0], 'Click `button`');
		assert.match(commands.steps[0], /exits with code 0 both before and after\.$/);
		assert.match(commands.notes[0], /replays the output it printed/);
	});
});
