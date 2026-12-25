import assert from 'node:assert/strict';
import { symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { APP, startExample, writes } from '../../test-support/example-site.mjs';
import { FAKE_CREDENTIALS, FAKE_SECRET } from '../../test-support/fake-secret.mjs';
import { CliError } from '../core/cli-error.mjs';
import { withFiles } from '../project/workspace.mjs';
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
		assert.deepEqual(ready[2], { kind: 'lines', title: 'Read', text: 'hello' });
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
