import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { FAKE_CREDENTIALS, FAKE_SECRET } from '../../test-support/fake-secret.mjs';
import { UNWATCHED } from '../core/processes/memory.mjs';
import { run } from '../core/processes/processes.mjs';
import { canConfine } from './confine.mjs';
import {
	ensurePrepared,
	isFree,
	isolatedEnv,
	prepareSide,
	readSide,
	serveFolder,
	serveSide,
	servedFolder,
	servesPage,
	withFiles,
} from './workspace.mjs';

const NODE_APP = { kind: 'node', dir: 'app', installDir: '', install: null, build: null, start: null, env: {} };

/** A token, and a command that prints it and does not hold it whole. */
const TOKEN = FAKE_CREDENTIALS['a GitHub token'];
const PRINT_TOKEN = `node -e "console.log('token ' + '${TOKEN.slice(0, 3)}' + '${TOKEN.slice(3)}')"`;

let root;

before(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), 'workspace-')));
});

after(() => rmSync(root, { recursive: true, force: true }));

/** Creates a run folder and a stand-in download that delivers an archive holding `files`. */
async function setUp(name, files, app) {
	const dir = join(root, name);
	const wrapper = join(root, `${name}-source`, 'octo-app-abc');

	mkdirSync(join(dir, 'logs'), { recursive: true });

	for (const [path, contents] of Object.entries(files)) {
		mkdirSync(dirname(join(wrapper, path)), { recursive: true });
		writeFileSync(join(wrapper, path), contents);
	}

	const archive = join(root, `${name}.tar.gz`);

	await run('tar', ['-czf', archive, '-C', dirname(wrapper), 'octo-app-abc']);

	const downloads = [];
	const download = async (repo, sha, file) => {
		downloads.push(sha);
		copyFileSync(archive, file);
	};

	return {
		state: {
			dir,
			repo: 'octo/app',
			baseSha: 'b',
			headSha: 'h',
			app: { ...NODE_APP, ...app },
			unconfined: !canConfine(),
		},
		download,
		downloads,
	};
}

describe('isolatedEnv', () => {
	it("passes on what a program needs to start, and none of the user's own values", () => {
		const env = isolatedEnv(
			join(root, 'env'),
			{ API_URL: 'http://localhost' },
			{
				PATH: '/bin',
				HOME: '/home/me',
				GH_TOKEN: FAKE_SECRET,
				AWS_SECRET_ACCESS_KEY: FAKE_SECRET,
			},
		);

		assert.equal(env.PATH, '/bin');
		assert.equal(env.API_URL, 'http://localhost');
		assert.equal(env.HOME, join(root, 'env', 'home'));
		assert.ok(!Object.values(env).includes(FAKE_SECRET));
	});

	it("tells the project's tools to open no browser, whatever the data file sets", () => {
		assert.equal(isolatedEnv(join(root, 'env'), { BROWSER: 'firefox' }).BROWSER, 'none');
	});

	it('tells the tools of a version manager where they are installed', () => {
		const home = join(root, 'manager');

		mkdirSync(join(home, '.rustup'), { recursive: true });

		const env = isolatedEnv(join(root, 'env'), {}, { PATH: '/bin', HOME: home });

		assert.equal(env.RUSTUP_HOME, join(home, '.rustup'));
		assert.ok(!('PYENV_ROOT' in env));
	});
});

describe('prepareSide', () => {
	it('unpacks the commit and runs install and build in their folders', async () => {
		const { state, download } = await setUp(
			'ready',
			{ 'app/a.txt': 'a' },
			{
				install: `node -e "require('fs').writeFileSync('installed', process.cwd())"`,
				build: `node -e "require('fs').writeFileSync('built', process.env.HOME)"`,
			},
		);
		const status = await prepareSide(state, 'head', download);

		assert.equal(status.state, 'ready', status.reason);
		assert.deepEqual(Object.keys(status.ms), ['download', 'install', 'build']);
		assert.deepEqual(readSide(state.dir, 'head'), status);

		const { stdout } = await run(
			'node',
			[
				'-p',
				`const f=require('fs');[f.readFileSync('installed','utf8'),f.readFileSync('app/built','utf8')].join()`,
			],
			{
				cwd: join(state.dir, 'head'),
			},
		);

		assert.equal(stdout.trim(), `${join(state.dir, 'head')},${join(state.dir, 'home')}`);
	});

	it('keeps the waiting period of the user for new packages in an install', async () => {
		const name = 'npm_config_min_release_age';
		const before = process.env[name];
		const install = `node -p "'waits ' + process.env.${name}"`;
		const { state, download } = await setUp('waiting', { 'app/a.txt': '' }, { install });

		process.env[name] = '9';

		try {
			assert.equal((await prepareSide(state, 'head', download)).state, 'ready');
		} finally {
			if (before === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = before;
			}
		}

		assert.match(readFileSync(join(state.dir, 'logs/head-install.log'), 'utf8'), /^waits 9$/m);
	});

	it('records a failed build with the end of its output', async () => {
		const { state, download } = await setUp(
			'failed',
			{ 'app/a.txt': '' },
			{ build: `node -e "throw new Error('no such module')"` },
		);
		const status = await prepareSide(state, 'base', download);

		assert.equal(status.state, 'failed');
		assert.match(status.reason, /failed in `app` of the base commit/);
		assert.match(status.reason, /^Error: no such module$/m);
	});

	it('hides the private values in what a failed build printed', async () => {
		const { state, download } = await setUp('told', { 'app/a.txt': '' }, { build: `${PRINT_TOKEN}; exit 1` });
		const { reason } = await prepareSide(state, 'base', download);

		assert.match(reason, /^token \[REDACTED\]$/m);
		assert.ok(!reason.includes(TOKEN));
	});

	it('shows the error itself when the tool printed it on standard output, before other text', async () => {
		const print =
			"console.log('x.csproj : error NU1903: a package is vulnerable'); console.error('banner'); process.exit(1)";
		const { state, download } = await setUp('hidden', { 'app/a.txt': '' }, { build: `node -e "${print}"` });

		assert.match(
			(await prepareSide(state, 'base', download)).reason,
			/error NU1903: a package is vulnerable\nbanner$/,
		);
	});

	it('runs no script of a commit that acts outside this computer, whatever the other commit says', async () => {
		for (const [step, scripts, app] of [
			['build', { build: 'touch ran && vercel deploy' }, { build: 'npm run build' }],
			[
				'build',
				{ prebuild: 'npm run send', send: 'touch ran; git push', build: 'node -v' },
				{ build: 'npm run build' },
			],
			[
				'install',
				{ postinstall: 'touch ran; npm publish' },
				{ install: 'npm install --offline', installDir: 'app' },
			],
		]) {
			const files = { 'app/package.json': JSON.stringify({ scripts }) };
			const { state, download } = await setUp(`outward-${step}-${Object.keys(scripts).length}`, files, app);
			const status = await prepareSide(state, 'base', download);

			assert.equal(status.state, 'failed');
			assert.match(status.reason, /acts outside this computer/);
			assert.ok(!existsSync(join(state.dir, 'base/app/ran')), `${step} ran`);
		}
	});

	it('runs no such script of another project in the commit', async () => {
		const files = {
			'app/package.json': '{}',
			'web/package.json': JSON.stringify({ scripts: { ship: 'touch ran; vercel deploy' } }),
			'node_modules/tool/package.json': JSON.stringify({ scripts: { build: 'npm publish' } }),
		};
		const outward = await setUp('outward-elsewhere', files, { build: 'npm --prefix ../web run ship' });
		const status = await prepareSide(outward.state, 'head', outward.download);

		assert.match(status.reason, /the script `ship` of the head commit acts outside this computer/);
		assert.ok(!existsSync(join(outward.state.dir, 'head/web/ran')));

		const local = await setUp('local-elsewhere', files, { build: 'npm --prefix ../web run build --if-present' });

		assert.equal((await prepareSide(local.state, 'head', local.download)).state, 'ready');
	});

	it('says when a commit does not have the application', async () => {
		const { state, download } = await setUp('absent', { 'README.md': '' }, {});

		const status = await prepareSide(state, 'base', download);

		assert.match(status.reason, /the base commit has no folder app/);
		assert.equal(status.isMissing, true);
	});
});

describe('limits on the code of a project', { skip: !canConfine() && 'only macOS has these limits' }, () => {
	/** Prepares a commit whose build runs a program, and returns how it went. */
	const buildWith = async (name, program, agreed = {}) => {
		const { state, download } = await setUp(
			name,
			{ 'app/build.js': program },
			{ build: 'node build.js', installDir: 'app' },
		);

		return prepareSide({ ...state, ...agreed }, 'head', download);
	};
	const write = (file) => `require('fs').writeFileSync(${JSON.stringify(file)}, 'x')`;

	it('stops a build that writes to the files of the user, and says what to ask before it may', async () => {
		const file = join(root, 'of-the-user.txt');
		const { state, reason } = await buildWith('limits-files', write(file));

		assert.equal(state, 'failed');
		assert.match(reason, /reaches outside its own files[\s\S]*Only after their yes: prepare .*--allow-unconfined/);
		assert.equal(existsSync(file), false);
	});

	it('runs it once the user agreed', async () => {
		const file = join(root, 'agreed.txt');

		assert.equal((await buildWith('limits-agreed', write(file), { unconfined: true })).state, 'ready');
		assert.equal(existsSync(file), true);
	});

	it('gives a build no internet, and says what to ask before it gets it', async () => {
		const { state, reason } = await buildWith(
			'limits-internet',
			`fetch('https://example.com').catch((error) => { console.error(error.cause); process.exit(1); });`,
		);

		assert.equal(state, 'failed');
		assert.match(reason, /Only after their yes: prepare .*--allow-internet/);
	});
});

describe('ensurePrepared', () => {
	it('prepares again only when the commands change, and never downloads twice', async () => {
		const { state, download, downloads } = await setUp('again', { 'app/a.txt': '' }, {});

		const left = join(state.dir, 'head/app/left');

		await ensurePrepared(state, download);
		writeFileSync(left, '');
		await ensurePrepared(state, download);
		assert.ok(existsSync(left), 'the same commands do not unpack the commit again');
		state.app = { ...state.app, build: 'node --version' };

		const statuses = await ensurePrepared(state, download);

		assert.deepEqual(downloads.sort(), ['b', 'h']);
		assert.ok('build' in statuses.head.ms);
		assert.ok(!existsSync(left));
	});

	it('returns a failure of another process once, then tries again', async () => {
		const { state, download } = await setUp('retried', { 'app/a.txt': '' }, { build: 'node ok.js' });
		const failed = await prepareSide(state, 'head', download);

		writeFileSync(join(state.dir, 'head.json'), JSON.stringify({ ...failed, reason: 'offline' }));
		assert.equal((await ensurePrepared(state, download)).head.reason, 'offline');
		assert.equal((await ensurePrepared(state, download)).head.reason, 'offline');

		writeFileSync(join(state.dir, 'head.json'), JSON.stringify({ ...failed, reason: 'offline', reportedBy: 1 }));
		assert.match((await ensurePrepared(state, download)).head.reason, /ok\.js/);
	});

	it('prepares a commit once when several processes ask at the same time', async () => {
		const build = `node -e "require('fs').appendFileSync('../../home/builds', 'x')"`;
		const { state, download } = await setUp('together', { 'app/a.txt': '' }, { build });

		await Promise.all(['b', 'h'].map((sha) => download('octo/app', sha, join(state.dir, `${sha}.archive`))));

		const script = `
			import { copyFileSync, readdirSync, writeFileSync } from 'node:fs';
			import { ensurePrepared } from ${JSON.stringify(import.meta.resolve('./workspace.mjs'))};
			const state = ${JSON.stringify(state)};
			writeFileSync(state.dir + '/started-' + process.pid, '');
			while (readdirSync(state.dir).filter((name) => name.startsWith('started-')).length < 6) {}
			const sides = await ensurePrepared(state, async (_, sha, file) => copyFileSync(state.dir + '/' + sha + '.archive', file));
			console.log(sides.base.state, sides.head.state);`;
		const results = await Promise.all(
			Array.from({ length: 6 }, () => run('node', ['--input-type=module', '-e', script])),
		);

		assert.deepEqual(
			results.map(({ stdout, stderr }) => stdout.trim() || stderr),
			Array.from({ length: 6 }, () => 'ready ready'),
		);
		assert.equal(readFileSync(join(state.dir, 'home', 'builds'), 'utf8'), 'xx');
	});

	it('unpacks only the commit again whose files a killed process had changed', async () => {
		const { state, download } = await setUp('killed', { 'app/a.txt': 'old' }, {});
		const pathOf = (side, name) => join(state.dir, side, 'app', name);

		await ensurePrepared(state, download);
		writeFileSync(pathOf('base', 'left.txt'), '');

		const before = readdirSync(state.dir).sort();
		const script = `
			import { writeFileSync } from 'node:fs';
			import { withFiles } from ${JSON.stringify(import.meta.resolve('./workspace.mjs'))};
			await withFiles(${JSON.stringify(state)}, ['head'], [{ path: 'given.txt', text: 'x' }], (removeLater) =>
				removeLater(async () => {
					writeFileSync(${JSON.stringify(pathOf('head', 'a.txt'))}, 'changed');
					process.kill(process.pid, 'SIGKILL');
				}, 'head'));`;

		await run('node', ['--input-type=module', '-e', script]);
		assert.equal(readFileSync(pathOf('head', 'a.txt'), 'utf8'), 'changed', 'the killed process put nothing back');
		assert.ok(existsSync(pathOf('head', 'given.txt')));

		await ensurePrepared(state, download);

		assert.equal(readFileSync(pathOf('head', 'a.txt'), 'utf8'), 'old');
		assert.ok(!existsSync(pathOf('head', 'given.txt')));
		assert.ok(existsSync(pathOf('base', 'left.txt')), 'the other commit is not unpacked again');
		assert.deepEqual(readdirSync(state.dir).sort(), before);
	});

	it('leaves a commit alone while a running process uses its files', async () => {
		const { state, download } = await setUp('in-use', { 'app/a.txt': '' }, {});

		await ensurePrepared(state, download);
		await withFiles(state, ['head'], [{ path: 'given.txt', text: 'x' }], async () => {
			await ensurePrepared(state, download);
			assert.ok(existsSync(join(state.dir, 'head/app/given.txt')));
		});
	});

	it('takes over from a process that died while preparing', async () => {
		const { state, download, downloads } = await setUp('died', { 'app/a.txt': '' }, {});
		const { stdout } = await run('node', ['-p', 'process.pid']);

		writeFileSync(join(state.dir, 'head.lock.0'), JSON.stringify({ pid: Number(stdout), startedAt: Date.now() }));

		const statuses = await Promise.all([ensurePrepared(state, download), ensurePrepared(state, download)]);

		assert.equal(statuses[0].head.state, 'ready');
		assert.deepEqual(downloads.sort(), ['b', 'h']);
	});

	it('prepares one commit after the other unless there is plenty of memory', async () => {
		const build = `node -e "const fs = require('fs'); fs.appendFileSync('../../home/order', 'in '); setTimeout(() => fs.appendFileSync('../../home/order', 'out '), 150)"`;
		const { state, download } = await setUp('one-by-one', { 'app/a.txt': '' }, { build });
		const statuses = await ensurePrepared(state, download, { ...UNWATCHED, hasPlenty: () => false });

		assert.deepEqual([statuses.base.state, statuses.head.state], ['ready', 'ready']);
		assert.equal(readFileSync(join(state.dir, 'home', 'order'), 'utf8'), 'in out in out ');
	});

	it('keeps no failure of a commit that was stopped because memory ran low', async () => {
		const { state, download } = await setUp('low', { 'app/a.txt': '' }, { build: 'node missing.js' });
		const memory = { ...UNWATCHED, hasPlenty: () => false, reason: () => 'it was stopped' };

		await assert.rejects(ensurePrepared(state, download, memory), { message: 'it was stopped', exitCode: 8 });
		assert.equal(readSide(state.dir, 'base'), null);
		assert.equal(readSide(state.dir, 'head'), null);
	});

	it('adds files before the build, in their folder', async () => {
		const build = `node -e "require('fs').copyFileSync('bench/a.txt', 'built.txt')"`;
		const { state, download } = await setUp('added', { 'app/a.txt': '' }, { build });
		const added = [{ path: 'bench/a.txt', text: 'mine' }];
		const statuses = await ensurePrepared({ ...state, added }, download);

		assert.equal(statuses.head.state, 'ready');
		assert.equal(readFileSync(join(state.dir, 'head/app/built.txt'), 'utf8'), 'mine');
	});

	it('never adds a file over one of the commit', async () => {
		const { state, download } = await setUp('taken', { 'app/a.txt': 'theirs' });
		const status = await prepareSide({ ...state, added: [{ path: 'a.txt', text: 'mine' }] }, 'head', download);

		assert.match(status.reason, /already has a file a\.txt/);
		assert.equal(readFileSync(join(state.dir, 'head/app/a.txt'), 'utf8'), 'theirs');
	});

	it('leaves nothing of an earlier build behind', async () => {
		const write = (name) => `node -e "require('fs').writeFileSync('${name}', '')"`;
		const { state, download } = await setUp('clean', { 'app/a.txt': '' }, { build: write('old.js') });

		await ensurePrepared(state, download);
		state.app = { ...state.app, build: write('new.js') };
		await ensurePrepared(state, download);

		assert.deepEqual(readdirSync(join(state.dir, 'head', 'app')).sort(), ['a.txt', 'new.js']);
	});
});

describe('withFiles', () => {
	let dir;

	const pathOf = (...parts) => join(dir, ...parts);
	const list = (side) => readdirSync(pathOf(side)).sort();

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'files-'));

		for (const side of ['base', 'head']) {
			mkdirSync(pathOf(side));
			writeFileSync(pathOf(side, 'rows.txt'), 'old');
			writeFileSync(pathOf(side, 'gone.txt'), 'old');
		}
	});

	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	/** Does some work with a file of the data on both commits. */
	const withGiven = (work) =>
		withFiles({ dir, app: { dir: '' } }, ['base', 'head'], [{ path: 'demo/given.txt', text: 'x' }], work);

	/** Changes, adds and removes files of a commit, as a command does. */
	const useFiles = async (side) => {
		writeFileSync(pathOf(side, 'rows.txt'), 'changed');
		writeFileSync(pathOf(side, 'made.txt'), 'x');
		rmSync(pathOf(side, 'gone.txt'));
	};

	it('puts back the files of one commit when asked, and leaves what a server wrote there', async () => {
		await withGiven(async (removeLater, reset) => {
			await removeLater(() => useFiles('base'), 'base');
			await removeLater(() => useFiles('head'), 'head');
			writeFileSync(pathOf('base', 'server.txt'), 'x');
			reset('base');

			assert.deepEqual(list('base'), ['demo', 'gone.txt', 'rows.txt', 'server.txt']);
			assert.equal(readFileSync(pathOf('base', 'rows.txt'), 'utf8'), 'old');
			assert.deepEqual(list('head'), ['demo', 'made.txt', 'rows.txt']);
		});
	});

	it('leaves both commits at the end as they were, also after a part that failed', async () => {
		const failing = withGiven(async (removeLater) => {
			await removeLater(() => useFiles('base'), 'base');
			await removeLater(async () => {
				await useFiles('head');

				throw new Error('stopped');
			}, 'head');
		});

		await assert.rejects(failing, /stopped/);
		assert.deepEqual(readdirSync(dir).sort(), ['base', 'head']);

		for (const side of ['base', 'head']) {
			assert.deepEqual(list(side), ['gone.txt', 'rows.txt']);
			assert.equal(readFileSync(pathOf(side, 'rows.txt'), 'utf8'), 'old');
		}
	});

	it('writes nothing outside a commit through a link that the project put in place of a folder', async () => {
		const outside = pathOf('outside');

		mkdirSync(outside);
		mkdirSync(pathOf('head', 'settings'));
		writeFileSync(pathOf('head', 'settings', 'profile'), 'of the project');

		await withGiven((removeLater) =>
			removeLater(async () => {
				rmSync(pathOf('head', 'settings'), { recursive: true });
				symlinkSync(outside, pathOf('head', 'settings'));
			}, 'head'),
		);

		assert.deepEqual(readdirSync(outside), []);
		assert.equal(readFileSync(pathOf('head', 'settings', 'profile'), 'utf8'), 'of the project');
	});

	it('adds no file through a link of a commit, which can lead outside', async () => {
		mkdirSync(pathOf('outside'));
		symlinkSync(pathOf('outside'), pathOf('base', 'demo'));

		await assert.rejects(
			withGiven(async () => {}),
			/the base commit has a link on the way to demo\/given\.txt/,
		);
		assert.deepEqual(readdirSync(pathOf('outside')), []);
	});

	it('goes on when a running server removes files meanwhile', async () => {
		const churn = `const fs = require('fs'); console.log('on'); for (;;) { for (let n = 0; n < 40; n += 1) { fs.mkdirSync('cache' + n); fs.writeFileSync('cache' + n + '/a', ''); } for (let n = 0; n < 40; n += 1) fs.rmSync('cache' + n, { recursive: true }); }`;
		const server = spawn(process.execPath, ['-e', churn], { cwd: pathOf('head') });

		try {
			await once(server.stdout, 'data');
			await withGiven(async (removeLater) => {
				for (let count = 0; count < 100; count += 1) {
					await removeLater(async () => {}, 'head');
				}

				server.kill();
				await once(server, 'close');
			});
		} finally {
			server.kill();
		}

		assert.equal(readFileSync(pathOf('head', 'rows.txt'), 'utf8'), 'old');
	});

	it('removes a folder that a running server goes on writing into', async () => {
		const busy = pathOf('head', 'busy');
		const writer = `const fs = require('fs'); fs.mkdirSync('busy'); for (let n = 0; n < 500; n += 1) fs.writeFileSync('busy/' + n, ''); let n = 500; const timer = setInterval(() => { if (!fs.existsSync('busy')) return clearInterval(timer); fs.writeFileSync('busy/' + (n += 1), ''); }, 1); console.log('on');`;
		let server;

		try {
			await withGiven((removeLater) =>
				removeLater(async () => {
					server = spawn(process.execPath, ['-e', writer], { cwd: pathOf('head') });
					await once(server.stdout, 'data');
				}, 'head'),
			);
		} finally {
			server.kill();
		}

		assert.equal(existsSync(busy), false);
	});
});

describe('servesPage', () => {
	it('needs a server, a plain site, or a built page on both commits', () => {
		const state = (app) => ({
			dir: join(root, 'pages'),
			app: { ...NODE_APP, dir: '', ...app },
			unconfined: !canConfine(),
		});

		mkdirSync(join(root, 'pages/base/dist'), { recursive: true });
		mkdirSync(join(root, 'pages/head/dist'), { recursive: true });
		writeFileSync(join(root, 'pages/base/dist/index.html'), 'x');

		assert.equal(servesPage(state({ start: 'node server.js' })), true);
		assert.equal(servesPage(state({ kind: 'static' })), true);
		assert.equal(servesPage(state({})), false);
		assert.equal(servesPage(state({ isServed: true })), true);

		writeFileSync(join(root, 'pages/head/dist/index.html'), 'x');
		assert.equal(servesPage(state({})), true);
	});
});

describe('isFree', () => {
	for (const host of ['127.0.0.1', '::1', '::']) {
		it(`sees a server that listens on ${host}`, async (test) => {
			const server = createServer();
			const failure = await new Promise((done) => {
				server.once('error', done);
				server.listen(0, host, () => done(null));
			});

			if (failure?.code === 'EADDRNOTAVAIL' || failure?.code === 'EAFNOSUPPORT') {
				test.skip('this computer has no such address');

				return;
			}

			assert.equal(failure, null);

			const { port } = server.address();

			assert.equal(await isFree(port), false);
			await new Promise((done) => server.close(done));
			assert.equal(await isFree(port), true);
		});
	}
});

describe('serveSide', () => {
	const SERVER = `require('http').createServer((q, r) => r.end('from the app')).listen(PORT, () => console.log('ready on http://localhost:' + PORT))`;

	it('serves through the command, on the port it is given', async () => {
		const { state, download } = await setUp(
			'serve',
			{ 'app/s.js': SERVER.replaceAll('PORT', 'process.env.PORT') },
			{ start: 'node s.js' },
		);

		await prepareSide(state, 'head', download);

		const site = await serveSide(state, 'head');

		try {
			assert.equal(await (await fetch(site.url)).text(), 'from the app');

			const port = Number(new URL(site.url).port);

			assert.ok(port >= 20_000 && port < 30_000, `the system could have given ${port} to another program`);
		} finally {
			await site.stop();
		}

		await assert.rejects(fetch(site.url));
	});

	it('finds a server that picks its own port and prints it', async () => {
		const code = `const s = require('http').createServer((q, r) => r.end('own port')).listen(0, () => console.log('Local: http://localhost:' + s.address().port + '/'))`;
		const { state, download } = await setUp('own-port', { 'app/s.js': code }, { start: 'node s.js' });

		await prepareSide(state, 'head', download);

		const site = await serveSide(state, 'head');

		try {
			assert.equal(await (await fetch(site.url)).text(), 'own port');
		} finally {
			await site.stop();
		}
	});

	it('never takes another program for the project, when the project prints its address', async () => {
		const other = createServer((_, response) => response.end('private'));

		await new Promise((done) => other.listen(0, '127.0.0.1', done));

		const proxy = `console.log('Proxying to http://localhost:${other.address().port}');`;
		const code = `${proxy} setTimeout(() => { ${SERVER.replaceAll('PORT', 'process.env.PORT')} }, 600)`;
		const { state, download } = await setUp('proxy', { 'app/s.js': code }, { start: 'node s.js' });

		await prepareSide(state, 'head', download);

		const site = await serveSide(state, 'head');

		try {
			assert.equal(await (await fetch(site.url)).text(), 'from the app');
		} finally {
			await site.stop();
			await new Promise((done) => other.close(done));
		}
	});

	it('serves the built folder when the command exits', async () => {
		const files = { 'app/dist/index.html': 'built page', 'app/package.json': '{}' };
		const { state, download } = await setUp('fallback', files, { start: 'node -e "process.exit(1)"' });

		await prepareSide(state, 'head', download);

		const site = await serveSide(state, 'head');

		try {
			assert.equal(await (await fetch(site.url)).text(), 'built page');
		} finally {
			await site.stop();
		}
	});

	it('serves no built folder in place of a server that a demo asks for', async () => {
		const files = { 'app/dist/index.html': 'built page' };
		const start = `node -e "console.log('no such option'); process.exit(1)"`;
		const { state, download } = await setUp('required', files, { start });

		await prepareSide(state, 'head', download);

		await assert.rejects(
			serveSide({ ...state, requiresStart: true }, 'head'),
			/did not serve a page on the head commit:\nno such option/,
		);
	});

	it('repeats what the command printed when there is nothing to serve', async () => {
		const start = `node -e "console.log('DATABASE_URL is not set'); process.exit(1)"`;
		const { state, download } = await setUp('nothing', { 'app/a.txt': '' }, { start });

		await prepareSide(state, 'head', download);

		await assert.rejects(
			serveSide(state, 'head'),
			/did not serve a page on the head commit:\nDATABASE_URL is not set/,
		);
	});

	it('hides the private values in what the command printed', async () => {
		const { state, download } = await setUp('silent', { 'app/a.txt': '' }, { start: `${PRINT_TOKEN}; exit 1` });

		await prepareSide(state, 'head', download);

		await assert.rejects(serveSide(state, 'head'), /did not serve a page on the head commit:\ntoken \[REDACTED\]$/);
	});
});

describe('servedFolder', () => {
	it('names the built folder, the plain folder, or nothing when a command serves', () => {
		const dir = join(root, 'served');
		const state = (app) => ({ dir, app: { ...NODE_APP, ...app } });

		mkdirSync(join(dir, 'head', 'app', 'dist'), { recursive: true });
		writeFileSync(join(dir, 'head', 'app', 'dist', 'index.html'), '');
		assert.equal(servedFolder(state({}), 'head'), 'dist');
		assert.equal(servedFolder(state({ kind: 'static' }), 'head'), '.');
		assert.equal(servedFolder(state({ start: 'x' }), 'head'), null);
		mkdirSync(join(dir, 'base', 'app'), { recursive: true });
		assert.equal(servedFolder(state({ outputDir: 'dist', isServed: true }), 'base'), '.');
	});
});

describe('serveFolder', () => {
	it('serves pages by folder and by name, and nothing outside the folder', async () => {
		const folder = join(root, 'site');

		mkdirSync(join(folder, 'docs'), { recursive: true });
		writeFileSync(join(folder, 'docs', 'index.html'), 'docs');
		writeFileSync(join(folder, 'about.html'), 'about');
		writeFileSync(join(root, 'private.txt'), 'private');
		symlinkSync(join(root, 'private.txt'), join(folder, 'linked.txt'));

		const site = await serveFolder(folder);

		try {
			assert.equal(await (await fetch(`${site.url}/docs/`)).text(), 'docs');
			assert.equal(await (await fetch(`${site.url}/about`)).text(), 'about');
			assert.equal((await fetch(`${site.url}/docs?a=1`)).url, `${site.url}/docs/?a=1`);
			assert.equal((await fetch(`${site.url}/%2e%2e%2fprivate.txt`)).status, 404);
			assert.equal((await fetch(`${site.url}/linked.txt`)).status, 404);
			assert.equal((await fetch(`${site.url}/100%.png`)).status, 404);
		} finally {
			await site.stop();
		}
	});

	it('answers an address without a file with the first page, only for a single-page application', async () => {
		const folder = join(root, 'single');

		mkdirSync(folder);
		writeFileSync(join(folder, 'index.html'), 'first');

		const [single, plain] = [await serveFolder(folder, { singlePage: true }), await serveFolder(folder)];

		try {
			assert.equal(await (await fetch(`${single.url}/search/a?b=1`)).text(), 'first');
			assert.equal((await fetch(`${single.url}/gone.js`)).status, 404);
			assert.match(await (await fetch(`${plain.url}/search`)).text(), /^Not found\..*"singlePage":true/);
		} finally {
			await Promise.all([single.stop(), plain.stop()]);
		}
	});

	it('follows a link into the folder around it that it may reach, and no address or link beyond the served one', async () => {
		const commit = join(root, 'commit');
		const folder = join(commit, 'build');

		mkdirSync(join(commit, 'data'), { recursive: true });
		mkdirSync(folder);
		writeFileSync(join(commit, 'data', 'one.json'), '1');
		writeFileSync(join(commit, 'settings.txt'), 'settings');
		writeFileSync(join(root, 'mine.txt'), 'mine');
		symlinkSync(join('..', 'data'), join(folder, 'data'));
		symlinkSync(join(root, 'mine.txt'), join(folder, 'mine.txt'));

		const [reaching, closed] = [await serveFolder(folder, { within: commit }), await serveFolder(folder)];

		try {
			assert.equal(await (await fetch(`${reaching.url}/data/one.json`)).text(), '1');
			assert.equal((await fetch(`${reaching.url}/mine.txt`)).status, 404);
			assert.equal((await fetch(`${reaching.url}/%2e%2e%2fsettings.txt`)).status, 404);
			assert.equal((await fetch(`${closed.url}/data/one.json`)).status, 404);
		} finally {
			await Promise.all([reaching.stop(), closed.stop()]);
		}
	});
});
