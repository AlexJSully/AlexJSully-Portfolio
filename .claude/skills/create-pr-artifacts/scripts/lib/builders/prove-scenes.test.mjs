import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { OPEN, USE, startExample } from '../../test-support/example-site.mjs';
import { withFiles } from '../project/workspace.mjs';
import { buildDemo } from './demo.mjs';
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
	}
});

after(() => stop());

/** Proves scenes as a demo does, once they are ready on head. */
const prove = (scenes, running = live) =>
	withFiles(running.run, ['base', 'head'], [], async (removeLater) => {
		const options = { removeLater, sites: [] };

		try {
			return await proveScenes(running, scenes, await prepareScenes(running, scenes, 'head', options), options);
		} finally {
			await Promise.all(options.sites.map((site) => site.stop()));
		}
	});

const menu = { kind: 'ui', title: 'Menu', path: '/', steps: OPEN, shows: SHOWS };
const tour = { kind: 'ui', title: 'Tour', path: '/same.html', steps: OPEN, shows: SHOWS };
const command = (code, more) => ({ kind: 'cli', title: 'Run', command: `node -e "${code}"`, shows: SHOWS, ...more });

describe('proveScenes', () => {
	it('says where each scene first differs', async () => {
		const { summary, notes } = await prove([
			menu,
			command("console.log(require('fs').statSync('index.html').size)"),
		]);

		assert.match(
			summary,
			/^scene 1 \("Menu"\) first differs: when it opens, at a#new "New"; scene 2 \("Run"\) first differs: line 1 is "\d+"/,
		);
		assert.equal(notes.length, 1);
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

	it('compares nothing when base did not build, and says so without its log', async () => {
		const failed = { ...live, failureOf: (side) => (side === 'base' ? '`make` failed:\n/secret/log' : null) };
		const { summary, notes } = await prove([tour], failed);

		assert.equal(summary, 'not compared with the base commit, which did not build: `make` failed:');
		assert.match(notes[0], /were not compared with the code before the pull request, because it did not build/);
	});
});

describe('buildDemo, against base', () => {
	const demoOf = (scenes, more) => buildDemo(live, { title: 'Menu', summary: 'It opens.', scenes, ...more });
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
		const { markdown, motion } = await demoOf([used(menu)]);

		assert.match(motion, /longest pause [\d.]+ s; scene 1 \("Menu"\) first differs: when it opens/);
		assert.match(markdown, /also played on the code before the pull request/);
	});
});
