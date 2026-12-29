import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { serve } from '../../test-support/browser.mjs';
import { OPEN, USE, startExample } from '../../test-support/example-site.mjs';
import { DRAG, DRAG_BY_SHARE, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { CliError } from '../core/cli-error.mjs';
import { withFiles } from '../project/workspace.mjs';
import { measureDemo } from './demo.mjs';
import { filmDemo } from './film-demo.mjs';
import { prepareScenes } from './prepare-scenes.mjs';
import { proveScenes } from './prove-scenes.mjs';

const SHOWS = { change: 'The menu is green.', files: ['index.html'] };
const SAME = `<!doctype html><button style="width:300px;height:90px" onclick="this.textContent += '!'">Same</button>`;

let live;
let stop;

before(async () => {
	({ live, stop } = await startExample());

	for (const side of ['base', 'head']) {
		writeFileSync(join(live.run.dir, side, 'same.html'), SAME);
		writeFileSync(
			join(live.run.dir, side, 'map.html'),
			mapPage(side === 'head' ? { camera: 60, builds: true } : {}),
		);
	}
});

after(() => stop());

/** Proves scenes as a demo does, once they are ready on head. */
const prove = (scenes, running = live) =>
	withFiles(running.run, ['base', 'head'], [], async (removeLater, reset) => {
		const options = { removeLater, reset, sites: [] };

		try {
			const head = await prepareScenes(running, scenes, 'head', options);

			return await proveScenes(running, scenes, { head }, options);
		} finally {
			await Promise.all(options.sites.map((site) => site.stop()));
		}
	});

const menu = { kind: 'ui', title: 'Menu', path: '/', steps: OPEN, shows: SHOWS };
const tour = { kind: 'ui', title: 'Tour', path: '/same.html', steps: OPEN, shows: SHOWS };
const road = { kind: 'ui', title: 'Road', path: '/map.html', steps: [DRAG], shows: SHOWS };

/** Returns the running example with a scene of the map in its data. */
const withScene = (scene) => ({ ...live, run: { ...live.run, scene: { about: 'one map', ...scene } } });
const command = (code, more) => ({ kind: 'cli', title: 'Run', command: `node -e "${code}"`, shows: SHOWS, ...more });

describe('proveScenes', () => {
	it('says where each scene first differs', async () => {
		const { summary, notes } = await prove([
			menu,
			command("console.log(require('fs').statSync('index.html').size)"),
		]);

		assert.match(
			summary,
			/^scene 1 \("Menu"\) first differs: when it opens, at a#new "New", before any step\. Is that the change itself, and not another starting point\?; scene 2 \("Run"\) first differs: line 1 is "\d+"/,
		);
		assert.equal(notes.length, 1);
	});

	it('refuses to compare a drag that starts on something else on base', async () => {
		const steps = [{ ...DRAG_BY_SHARE, value: '6.2%,12% > 20%,50%' }];

		writeFileSync(join(live.run.dir, 'base', 'near.html'), mapPage());
		writeFileSync(join(live.run.dir, 'head', 'near.html'), mapPage({ camera: -40, builds: true }));
		await assert.rejects(prove([{ ...road, path: '/near.html', steps }]), /"Road": .*scene/s);
		await assert.rejects(prove([road], withScene({ things: THINGS })), /"Road": .*the depot.*60 pixels/s);
	});

	it('compares what the same drag does once both commits start from one view', async () => {
		const { summary } = await prove([road], withScene({ things: THINGS, set: 'game.look(30)' }));

		assert.match(summary, /^scene 1 \("Road"\) first differs: after `drag the depot "the home"`, at canvas#game/);
	});

	it('takes no difference that is there before a drag for something that the drag does', async () => {
		for (const [side, label] of Object.entries({ base: 'One', head: 'Two' })) {
			writeFileSync(join(live.run.dir, side, 'label.html'), mapPage({ label }));
		}

		await assert.rejects(
			prove([{ ...road, path: '/label.html' }], withScene({ things: THINGS })),
			/scene 1 \("Road"\) differs from the base commit only when it opens, .* no step makes a difference of its own/,
		);
	});

	it('refuses input that is another one on base, and compares only what uses the input', async () => {
		const input = { kind: 'input', title: 'Site', path: 'site', open: [{ file: 'a.txt', look: 'here' }] };
		const write = (side, text) => {
			mkdirSync(join(live.run.dir, side, 'site'), { recursive: true });
			writeFileSync(join(live.run.dir, side, 'site', 'a.txt'), text);
		};

		write('base', 'here');
		write('head', 'here');

		const { summary } = await prove([input, menu]);

		assert.match(summary, /^scene 2 \("Menu"\) first differs: /);
		write('head', 'also here');
		await assert.rejects(
			prove([input, menu]),
			/scene 1 \("Site"\) shows files that are not the same on the base.*Let `prepare` write no time and no full path into it$/,
		);
	});

	it('refuses input that differs only where the scene does not show it', async () => {
		const input = { kind: 'input', title: 'Hidden', path: 'hidden', open: [{ file: 'a.txt', look: 'here' }] };
		const lines = ['here', ...Array.from({ length: 40 }, (_, line) => `line ${line}`)].join('\n');

		for (const side of ['base', 'head']) {
			mkdirSync(join(live.run.dir, side, 'hidden'), { recursive: true });
			writeFileSync(join(live.run.dir, side, 'hidden', 'a.txt'), `${lines}\n${side}`);
			writeFileSync(join(live.run.dir, side, 'hidden', `${side}.txt`), 'x');
		}

		await assert.rejects(
			prove([input, menu]),
			/scene 1 \("Hidden"\) shows files that are not the same on the base commit \(`a\.txt`, `base\.txt`, `head\.txt`\)/,
		);

		for (const side of ['base', 'head']) {
			writeFileSync(join(live.run.dir, side, 'hidden', `y-${side}.txt`), 'x');
			writeFileSync(join(live.run.dir, side, 'hidden', `z-${side}.txt`), 'x');
		}

		await assert.rejects(prove([input, menu]), /`head\.txt`, `y-base\.txt`, `y-head\.txt` and 2 more\)/);
	});

	it('says where a change does show, and refuses a scene on another screen while it shows on the chosen one', async () => {
		for (const side of ['base', 'head']) {
			writeFileSync(
				join(live.run.dir, side, 'narrow.html'),
				`<!doctype html><meta name="viewport" content="width=device-width"><style>@media(max-width:400px){h1{color:${side === 'head' ? 'lime' : 'red'}}}</style><h1>Hello</h1><button>Go</button>`,
			);
		}

		const narrow = { ...tour, path: '/narrow.html' };

		await assert.rejects(
			prove([narrow]),
			/scene 1 \("Tour"\) is the same .*The change does show in scene 1 \("Tour"\) on a phone, with "size":"phone"$/,
		);
		assert.match(
			(await prove([{ ...narrow, size: 'phone' }])).summary,
			/^scene 1 \("Tour"\) first differs: when it opens/,
		);
		await assert.rejects(
			prove([{ ...menu, size: 'phone' }]),
			/scene 1 \("Menu"\) is on a phone, though this pull request is shown on a desktop and the change shows there too, in a window of 1600 by 1000\. Leave out its `size`/,
		);
	});

	it('names every scene that is the same on base, and none that differs', async () => {
		await assert.rejects(prove([menu, tour, command('console.log(1)')]), ({ message }) => {
			assert.match(
				message,
				/^scene 2 \("Tour"\), scene 3 \("Run"\) are the same on the base commit at every step/,
			);
			assert.match(message, /Remove them, or change the steps/);

			return true;
		});
	});

	it('refuses a tour of pages that only look different, and takes one of them or a new thing to use', async () => {
		const looks = { ...menu, steps: [{ action: 'hover', selector: 'button' }] };

		await assert.rejects(
			prove([looks, { ...looks, title: 'Again' }]),
			/^CliError: scene 1 \("Menu"\), scene 2 \("Again"\) only look different: .* "compare":true/,
		);
		await assert.rejects(
			prove([looks, { ...menu, title: 'New', steps: [{ action: 'hover', selector: '#new' }] }, looks]),
			/^CliError: scene 1 \("Menu"\), scene 3 \("Menu"\) only look different/,
		);
		assert.match((await prove([looks])).summary, /first differs: when it opens/);
		assert.match(
			(await prove([looks, { ...menu, steps: [...OPEN, { action: 'hover', selector: '#new' }] }])).summary,
			/scene 2/,
		);
	});

	it('takes a reason for one, and repeats it in the notes', async () => {
		const { notes } = await prove([menu, { ...tour, sameBefore: 'Only the easing differs.' }]);

		assert.match(notes.join('\n'), /"Tour" looks the same before the pull request: Only the easing differs\./);
	});

	it('compares no command that only prepares a scene, and compares the file it makes', async () => {
		const write = command("require('fs').writeFileSync('made.txt', require('fs').readFileSync('index.html'))", {
			shows: undefined,
		});
		const file = { kind: 'file', title: 'Read', file: 'made.txt', shows: SHOWS };

		assert.match((await prove([write, file])).summary, /^scene 2 \("Read"\) first differs: line \d+ is /);
	});

	it('takes a command that prints the same when the file it made differs, and no other command', async () => {
		const write = command(
			"require('fs').writeFileSync('made.txt', require('fs').readFileSync('index.html')); console.log('saved')",
		);
		const file = { kind: 'file', title: 'Read', file: 'made.txt', shows: SHOWS };

		assert.match(
			(await prove([write, file])).summary,
			/^scene 1 \("Run"\) first differs: in the file that it makes; scene 2 \("Read"\) first differs: line/,
		);
		await assert.rejects(
			prove([command('console.log(1)', { title: 'Idle' }), write, file]),
			/^CliError: scene 1 \("Idle"\) is the same on the base commit/,
		);
	});

	it('credits a file to the command that made it, whatever runs between them', async () => {
		const write = command(
			"require('fs').writeFileSync('made.txt', require('fs').readFileSync('index.html')); console.log('saved')",
		);
		const idle = command('console.log(1)', { title: 'Idle' });
		const file = { kind: 'file', title: 'Read', file: 'made.txt', shows: SHOWS };

		await assert.rejects(
			prove([write, idle, file]),
			/^CliError: scene 2 \("Idle"\) is the same on the base commit/,
		);
		assert.match(
			(await prove([write, { ...idle, shows: undefined }, file])).summary,
			/^scene 1 \("Run"\) first differs: in the file that it makes; scene 3 \("Read"\) first differs: line/,
		);
	});

	it('counts a file that base does not make', async () => {
		const write = command(
			"require('fs').existsSync('only-head.txt') && require('fs').writeFileSync('made.txt', '1')",
		);
		const file = { kind: 'file', title: 'Read', file: 'made.txt', shows: SHOWS };

		writeFileSync(join(live.run.dir, 'head', 'only-head.txt'), '1');

		assert.match(
			(await prove([{ ...write, shows: undefined }, file])).summary,
			/the base commit cannot show it: no command of the demo made `made\.txt`/,
		);
	});

	it('repeats a command on base as if it had never run there', async () => {
		for (const [side, rows] of Object.entries({ base: '3', head: '4' })) {
			writeFileSync(join(live.run.dir, side, 'rows.txt'), rows);
			writeFileSync(join(live.run.dir, side, 'log.txt'), '');
		}

		const read = "const fs = require('fs'); const rows = fs.readFileSync('rows.txt', 'utf8');";
		const making = command(
			`${read} console.log('rows ' + (fs.existsSync('done.txt') ? 0 : rows)); fs.writeFileSync('done.txt', rows)`,
		);
		const changing = command(
			`${read} console.log('rows ' + (fs.readFileSync('log.txt', 'utf8') ? 0 : rows)); fs.writeFileSync('log.txt', rows)`,
		);
		const keeping = command(`${read} fs.existsSync('kept.txt') || fs.writeFileSync('kept.txt', rows)`, {
			shows: undefined,
		});
		const file = { kind: 'file', title: 'Read', file: 'kept.txt', shows: SHOWS };

		assert.match((await prove([making])).summary, /first differs: line 1 is "rows 4", and was "rows 3"/);
		assert.match((await prove([changing])).summary, /first differs: line 1 is "rows 4", and was "rows 3"/);
		assert.match((await prove([keeping, file])).summary, /first differs: line 1 is "4", and was "3"/);
	});

	it('refuses a file that base makes only once, because nobody can tell what changes in it by itself', async () => {
		const outside = join(live.run.dir, 'media', 'used.txt').replaceAll('\\', '/');
		const make = command(
			`const fs = require('fs'); const isBase = process.cwd().endsWith('base'); if (!isBase || !fs.existsSync('${outside}')) fs.writeFileSync('single.txt', isBase ? 'a' : 'b'); if (isBase) fs.writeFileSync('${outside}', '1')`,
			{ shows: undefined },
		);
		const file = { kind: 'file', title: 'Read', file: 'single.txt', shows: SHOWS };

		await assert.rejects(
			prove([make, file]),
			/^CliError: scene 2 \("Read"\) cannot be compared: the base commit could not show it a second time: no command of the demo made `single\.txt`/,
		);
	});

	it('refuses a page whose steps head cannot repeat before it shows a difference', async () => {
		let uses = 0;
		const once = await serve((request, response) => {
			uses += request.method === 'POST' ? 1 : 0;
			response.setHeader('content-type', 'text/html');
			response.end(
				uses > 0
					? '<h1>Offer</h1>'
					: `<h1>Offer</h1><button onclick="fetch('/', { method: 'POST' })">Claim</button>`,
			);
		});

		try {
			await fetch(once.url, { method: 'POST' });
			await assert.rejects(
				prove([{ ...menu, title: 'Claim' }], { ...live, urlOf: async () => once.url }),
				/^CliError: scene 1 \("Claim"\) cannot be compared with the base commit: head could not repeat its steps after `click button`/,
			);
		} finally {
			await once.stop();
		}
	});

	it('takes several restyled pages when their steps do something else than on base', async () => {
		const results = { base: ['Old', '10'], head: ['New', '12'] };

		for (const [side, [heading, total]] of Object.entries(results)) {
			writeFileSync(
				join(live.run.dir, side, 'total.html'),
				`<h1>${heading}</h1><button onclick="document.querySelector('p').textContent = 'Total ${total}'">Add</button><p></p>`,
			);
		}

		const total = { ...menu, title: 'Total', path: '/total.html' };

		assert.match((await prove([total, { ...total, title: 'Again' }])).summary, /scene 2 \("Again"\) first differs/);
	});

	it('compares nothing when base did not build, and says so without its log', async () => {
		const failed = { ...live, failureOf: (side) => (side === 'base' ? '`make` failed:\n/secret/log' : null) };
		const { summary, notes } = await prove([tour], failed);

		assert.equal(summary, 'not compared with the base commit, which did not build: `make` failed:');
		assert.match(notes[0], /were not compared with the code before the pull request, because it did not build/);
	});

	it('compares nothing when base does not have the project, and does not say that its build failed', async () => {
		const reason = 'the base commit has no folder app';
		const added = {
			...live,
			failureOf: (side) => (side === 'base' ? reason : null),
			lacksProject: (side) => side === 'base',
		};
		const { summary, notes } = await prove([tour], added);

		assert.equal(summary, 'not compared with the base commit, which does not have this project');
		assert.match(notes[0], /does not have this project, so there was nothing to compare with/);
	});

	it('refuses a demo that cannot be prepared on base, since nothing is then compared', async () => {
		const prepare = [`node -e "process.exit(process.cwd().endsWith('base') ? 1 : 0)"`];

		await assert.rejects(
			filmDemo(live, { scenes: [{ ...menu, steps: USE }], prepare }),
			/^CliError: the demo could not be prepared on the base commit/,
		);
	});

	it('takes no failure to run base for a difference', async () => {
		const noServer = {
			...live,
			urlOf: async (side) => {
				if (side === 'base') {
					throw new CliError('`npm start` did not answer:\n/secret/log');
				}

				return live.urlOf(side);
			},
		};
		const { summary, notes } = await prove([tour], noServer);

		assert.equal(summary, 'not compared with the base commit, which did not run: `npm start` did not answer:');
		assert.match(notes[0], /were not compared with the code before the pull request, because it did not run/);
	});
});

describe('measureDemo, against base', () => {
	const demoOf = (scenes, more) => measureDemo(live, { title: 'Menu', summary: 'It opens.', scenes, ...more });
	const used = (scene) => ({ ...scene, steps: USE });

	it('refuses a demo with a scene that the change has nothing to do with', async () => {
		await assert.rejects(demoOf([used(menu), used(tour)]), /scene 2 \("Tour"\) is the same on the base commit/);
	});

	it('refuses to play the same page twice side by side', async () => {
		await assert.rejects(
			demoOf([used(tour)], { compare: true }),
			/scene 1 \("Tour"\) is the same on the base commit/,
		);
	});

	it('makes the demo of a scene that differs, and prints where', async () => {
		const { measured, summary } = await demoOf([used(menu)]);

		assert.match(summary, /longest pause [\d.]+ s; scene 1 \("Menu"\) first differs: when it opens/);
		assert.match(measured.notes.join(' '), /also played on the code before the pull request/);
	});
});
