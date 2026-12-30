import assert from 'node:assert/strict';
import { existsSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { APP, startExample, writes } from '../../test-support/example-site.mjs';
import { FAKE_CREDENTIALS, FAKE_SECRET } from '../../test-support/fake-secret.mjs';
import { CliError } from '../core/cli-error.mjs';
import { withFiles } from '../project/workspace.mjs';
import { stopSites } from './live.mjs';
import { prepareScenes } from './prepare-scenes.mjs';

let live;
let stop;

before(async () => {
	({ live, stop } = await startExample());
});

after(() => stop());

/** Gets scenes ready on head, with the files of a demo. */
const prepare = (scenes, { files = [], ...more } = {}) =>
	withFiles(live.run, ['head'], files, (removeLater) =>
		prepareScenes(live, scenes, 'head', { removeLater, sites: [], ...more }),
	);

describe('prepareScenes', () => {
	it('returns one entry per scene, in which a file is what the command before it made', async () => {
		const card = { kind: 'text', title: 'Ask', text: 'x' };
		const ready = await prepare([
			card,
			{ kind: 'cli', title: 'Make', command: writes('a.txt', 'hello') },
			{ kind: 'file', title: 'Read', file: 'a.txt' },
		]);

		assert.deepEqual(ready[0], card);
		assert.equal(ready[1].recording.status, 0);
		assert.deepEqual(ready[1].made, ['a.txt']);
		assert.deepEqual(ready[2], { kind: 'lines', title: 'Read', text: 'hello' });
	});

	it('reads the input of a scene, and asks for a copy of it when base has none', async () => {
		const files = [{ path: 'demo/guide/a.json', text: '{ "status": "draft" }' }];
		const scene = { kind: 'input', title: 'Guide', path: 'demo/guide', open: [{ file: 'a.json', look: 'draft' }] };
		const [shown] = await prepare([scene], { files });

		assert.deepEqual([shown.kind, shown.title, shown.opened[0].lines[0]], ['input', 'Guide', files[0].text]);
		await assert.rejects(
			prepareScenes(live, [scene], 'base', { sites: [] }),
			({ message, isPreparation }) => isPreparation && /give the demo its own copy in `files`/.test(message),
		);
	});

	it('runs what gets the demo ready first, off camera, and keeps it out of what a scene can show', async () => {
		const offCamera = [writes('seed.txt', 'ready')];
		const print = `node -p "require('fs').readFileSync('seed.txt', 'utf8')"`;
		const ready = await prepare([{ kind: 'cli', title: 'Use', command: print }], { offCamera });

		assert.equal(ready.length, 1);
		assert.equal(ready[0].recording.pieces.map(({ text }) => text).join(''), 'ready\n');
		assert.ok(!existsSync(join(live.run.dir, 'head', 'seed.txt')));
		await assert.rejects(
			prepare(
				[
					{ kind: 'cli', title: 'Use', command: print },
					{ kind: 'file', title: 'Read', file: 'seed.txt' },
				],
				{ offCamera },
			),
			/`seed\.txt` was there before the demo/,
		);
	});

	it('refuses a command that reads what was made off camera, unless a scene before it shows that', async () => {
		const files = [{ path: 'demo/seed/a.json', text: '{}' }];
		const offCamera = [`node -e "require('fs').cpSync('demo/seed', 'demo/run', { recursive: true })"`];
		const command = { kind: 'cli', title: 'Build', command: 'node -p 1 demo/run' };
		const shown = { kind: 'input', title: 'Run', path: 'demo/run', open: [{ file: 'a.json', look: '{}' }] };
		const refused =
			/^CliError: scene 1 \("Build"\) reads `demo\/run`, which a command in `prepare` made off camera, .* `input` scene/;

		await assert.rejects(prepare([command], { files, offCamera }), refused);
		assert.equal((await prepare([shown, command], { files, offCamera })).length, 2);
	});

	it('takes a command that reads the project, or runs what `prepare` built', async () => {
		const offCamera = [writes('built.cjs', 'console.log(1)')];
		const read = { kind: 'cli', title: 'Read', command: 'node -p 1 index.html' };
		const run = { kind: 'cli', title: 'Run', command: 'node built.cjs' };

		assert.equal((await prepare([read, run], { offCamera })).length, 2);
	});

	it('stops at the first command that cannot get the demo ready, and repeats what it printed', () =>
		assert.rejects(
			prepare([], { offCamera: [`node -e "console.log('no database'); process.exit(2)"`, 'node -v'] }),
			/^CliError: the demo could not be prepared on the head commit\. `node -e .*` exited with code 2 and printed:\nno database$/,
		));

	it('says how to get the demo ready when only base cannot run a command', () =>
		assert.rejects(
			withFiles(live.run, ['base'], [], (removeLater) =>
				prepareScenes(live, [], 'base', { removeLater, sites: [], offCamera: ['node -e "process.exit(2)"'] }),
			),
			({ message, isPreparation }) =>
				isPreparation && /on the base commit\. `node .*` exited with code 2\. .* in `files`$/.test(message),
		));

	it('marks a web page that a command made, which is filmed at reading size', async () => {
		const sites = [];

		try {
			const [, page] = await prepare(
				[
					{ kind: 'cli', title: 'Make', command: writes('a.html', '<p>1</p>') },
					{ kind: 'file', title: 'Read', file: 'a.html' },
				],
				{ sites },
			);

			assert.deepEqual([page.kind, page.isResult], ['page', true]);
		} finally {
			await stopSites(sites);
		}
	});

	it('refuses a picture whose words can be about a real person, and takes the numbers of its paths', async () => {
		const prepareSvg = (words) =>
			prepare([
				{ kind: 'cli', title: 'Make', command: writes('a.svg', `<svg><path d=\\'M8.8.8.8\\'/>${words}</svg>`) },
				{ kind: 'file', title: 'See', file: 'a.svg' },
			]);

		assert.equal((await prepareSvg('<text>Call 555-0100</text>'))[1].kind, 'picture');
		await assert.rejects(
			prepareSvg('<text>Call 555-234-<tspan>5678</tspan> or 555-234-5678</text>'),
			({ message }) => {
				assert.match(message, /^`a\.svg` holds a phone number/);
				assert.doesNotMatch(message, /5678/);

				return true;
			},
		);
	});

	it('gives a scene what is different in it, and says when its page may use service workers', async () => {
		const shows = { change: 'It is green.', files: ['index.html'] };
		const page = { kind: 'ui', title: 'z', path: '/', shows };
		const [first] = await prepare([page]);
		const [second] = await withFiles(live.run, ['head'], [], (removeLater) =>
			prepareScenes({ ...live, usesServiceWorkers: true }, [page], 'head', { removeLater, sites: [] }),
		);

		assert.deepEqual([first.change, first.usesServiceWorkers], ['It is green.', false]);
		assert.equal(second.usesServiceWorkers, true);
	});

	it('hides a secret variable of the application in a text file that a command made', async () => {
		const run = { ...live.run, app: { ...APP, env: { DB_TOKEN: FAKE_SECRET } } };
		const scenes = [
			{ kind: 'cli', title: 'Make', command: writes('secret.txt', `with ${FAKE_SECRET}`) },
			{ kind: 'file', title: 'Read', file: 'secret.txt' },
		];
		const [, file] = await withFiles(run, ['head'], [], (removeLater) =>
			prepareScenes({ ...live, run }, scenes, 'head', { removeLater, sites: [] }),
		);

		assert.equal(file.text, 'with [REDACTED]');
	});

	it('goes on past a file that no command made when it is told what stands for it', async () => {
		const orElse = (error) => ({ kind: 'unable', reason: error.message });
		const ready = await prepare(
			[
				{ kind: 'cli', title: 'x', command: 'node -v' },
				{ kind: 'file', title: 'y', file: 'gone.txt' },
				{ kind: 'ui', title: 'z', path: '/' },
			],
			{ orElse },
		);

		assert.deepEqual(
			ready.map(({ kind }) => kind),
			['cli', 'unable', 'page'],
		);
		await assert.rejects(prepare([{ kind: 'file', title: 'y', file: 'gone.txt' }]), CliError);
	});

	it('refuses to show a file of the data as something that a command made', async () => {
		await assert.rejects(
			prepare(
				[
					{ kind: 'cli', title: 'x', command: 'node -v' },
					{ kind: 'file', title: 'y', file: 'demo/result.txt' },
				],
				{ files: [{ path: 'demo/result.txt', text: 'Everything works' }] },
			),
			/`demo\/result\.txt` was there before the demo/,
		);
	});

	for (const [what, command, file, message] of [
		['that nothing made', 'node -v', 'gone.html', /no command of the demo made `gone\.html`/],
		['that was there before', 'node -v', 'index.html', /`index\.html` was there before the demo/],
		[
			'with a private value',
			writes('key.html', FAKE_CREDENTIALS['a GitHub token']),
			'key.html',
			/`key\.html` contains a GitHub token/,
		],
		['of an unknown kind', writes('a.bin', String.raw`\0`), 'a.bin', /not a web page, a picture or text/],
	]) {
		it(`refuses a file ${what}`, () =>
			assert.rejects(
				prepare([
					{ kind: 'cli', title: 'x', command },
					{ kind: 'file', title: 'y', file },
				]),
				message,
			));
	}

	it('repeats what a failed command printed when its file is missing', () =>
		assert.rejects(
			prepare([
				{ kind: 'cli', title: 'x', command: `node -e "console.log('no such item'); process.exit(3)"` },
				{ kind: 'file', title: 'y', file: 'gone.html' },
			]),
			/made `gone\.html` in the application's folder\. `node -e .*` exited with code 3 and printed:\nno such item/,
		));

	it(
		'follows no link out of the commit',
		{ skip: process.platform === 'win32' && 'Windows asks for a right to make links' },
		async () => {
			writeFileSync(join(live.run.dir, 'outside.txt'), 'x');
			symlinkSync(join(live.run.dir, 'outside.txt'), join(live.run.dir, 'head', 'link.txt'));

			await assert.rejects(
				prepare([
					{ kind: 'cli', title: 'x', command: 'node -v' },
					{ kind: 'file', title: 'y', file: 'link.txt' },
				]),
				/no command of the demo made `link\.txt`/,
			);
		},
	);

	it('runs no script that acts outside this computer, and lets nothing stand for it', async () => {
		writeFileSync(join(live.run.dir, 'head', 'package.json'), '{"scripts":{"go":"vercel deploy"}}');

		await assert.rejects(
			prepare([{ kind: 'cli', title: 'x', command: 'npm run go' }], {
				orElse: () => assert.fail('must not go on'),
			}),
			/the script `go` of the head commit acts outside this computer/,
		);
	});
});
