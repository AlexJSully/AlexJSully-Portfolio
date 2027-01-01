import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { completeApp, detectApp, findProject, outwardScript } from './detect-app.mjs';

/** Detects the application in a repository given as a map of paths to contents. */
function detect(files, changed) {
	return detectApp({
		paths: Object.keys(files),
		changed,
		readFile: async (path) => files[path] ?? null,
	});
}

/** Returns the text of a package.json. */
function manifest(scripts, dependencies = { react: '19.0.0' }) {
	return JSON.stringify({ scripts, dependencies });
}

describe('detectApp', () => {
	it('uses the lockfile and the scripts of a single project', async () => {
		const app = await detect(
			{
				'package.json': manifest({ dev: 'next', build: 'next build', start: 'next start' }),
				'package-lock.json': '',
			},
			['src/page.tsx'],
		);

		assert.equal(app.kind, 'node');
		assert.match(app.install, /^npm ci --ignore-scripts/);
		assert.equal(app.build, 'npm run build');
		assert.equal(app.start, 'npm run start');
	});

	it('picks the package most changes belong to, and installs where the lockfile is', async () => {
		const app = await detect(
			{
				'package.json': manifest({ build: 'turbo' }),
				'pnpm-lock.yaml': '',
				'apps/web/package.json': manifest({ build: 'vite build', preview: 'vite preview' }),
				'apps/docs/package.json': manifest({ build: 'x', start: 'y' }),
			},
			['apps/docs/a.tsx', 'apps/web/src/a.tsx', 'apps/web/src/b.tsx'],
		);

		assert.equal(app.dir, 'apps/web');
		assert.equal(app.installDir, '');
		assert.match(app.install, /^pnpm install --frozen-lockfile/);
		assert.equal(app.start, 'pnpm run preview');
	});

	it('skips a package that has nothing to serve or build', async () => {
		const app = await detect(
			{ 'package.json': manifest({ start: 'node .' }), 'packages/ui/package.json': manifest({ lint: 'eslint' }) },
			['packages/ui/a.tsx'],
		);

		assert.equal(app.dir, '');
	});

	it('does not build for a development server', async () => {
		const app = await detect({ 'package.json': manifest({ dev: 'vite', build: 'vite build' }), 'yarn.lock': '' }, [
			'a.tsx',
		]);

		assert.equal(app.build, null);
		assert.equal(app.start, 'yarn run dev');
	});

	it('spells the install for Yarn 2 and later', async () => {
		const files = { 'package.json': manifest({ start: 'x' }), 'yarn.lock': '', '.yarnrc.yml': '' };

		assert.equal((await detect(files, ['a.ts'])).install, 'yarn install --immutable --mode=skip-build');
	});

	it('knows Yarn 2 and later by the version that the project names, or by its lockfile', async () => {
		const installOf = async (lockfile, packageManager) => {
			const files = {
				'package.json': JSON.stringify({ scripts: { start: 'x' }, packageManager }),
				'yarn.lock': lockfile,
			};

			return (await detect(files, ['a.ts'])).install;
		};

		assert.equal(await installOf('', 'yarn@4.5.0+sha512.abc'), 'yarn install --immutable --mode=skip-build');
		assert.equal(await installOf('__metadata:\n  version: 8\n'), 'yarn install --immutable --mode=skip-build');
		assert.match(await installOf('# yarn lockfile v1\n', 'yarn@1.22.22'), /^yarn install --frozen-lockfile/);
	});

	it('uses the package manager that the root of the project names, where more than one has a lockfile', async () => {
		const files = {
			'package.json': JSON.stringify({ packageManager: 'pnpm@10.1.0' }),
			'package-lock.json': '',
			'pnpm-lock.yaml': '',
			'apps/web/package.json': manifest({ start: 'next start' }),
		};
		const app = await detect(files, ['apps/web/a.tsx']);

		assert.match(app.install, /^pnpm install/);
		assert.equal(app.start, 'pnpm run start');
	});

	it('installs nothing when the project has no packages', async () => {
		assert.equal((await detect({ 'package.json': manifest({ start: 'node .' }, {}) }, ['a.js'])).install, null);
	});

	it('serves the folder of a changed page that has no project around it', async () => {
		const app = await detect({ 'demo/index.html': '', 'README.md': '' }, ['demo/index.html']);

		assert.equal(app.kind, 'static');
		assert.equal(app.dir, 'demo');
		assert.equal(app.path, '/');
		assert.equal((await detect({ 'demo/about.html': '' }, ['demo/about.html'])).path, '/about.html');
	});

	it('finds the page a changed stylesheet belongs to', async () => {
		assert.equal((await detect({ 'site/index.html': '', 'site/css/a.css': '' }, ['site/css/a.css'])).dir, 'site');
	});

	it('recognizes an extension that VS Code runs in a browser, whatever its scripts are', async () => {
		const extension = {
			engines: { vscode: '^1.100.0' },
			browser: './dist/web.js',
			devDependencies: { '@vscode/test-web': '0.0.81' },
		};
		const find = (more) => detect({ 'package.json': JSON.stringify({ ...extension, ...more }) }, ['src/a.ts']);

		assert.equal((await find()).isWebExtension, true);
		assert.equal((await find()).build, null);
		assert.equal(await find({ browser: undefined }), null);
		assert.equal((await find({ devDependencies: {}, scripts: { build: 'x' } })).isWebExtension, undefined);
	});

	it('never starts a tool, and names the command it left out', async () => {
		const scripts = { build: 'tsc', start: 'npm run build && node ./build/index.js' };
		const app = await detect({ 'package.json': manifest(scripts, { axios: '1.0.0' }) }, ['src/index.ts']);

		assert.equal(app.start, null);
		assert.equal(app.unproven, 'npm run start');
		assert.equal(app.build, 'npm run build');
	});

	for (const [what, scripts, dependencies, expected] of [
		['a server of its own', { start: 'node server.js' }, {}, 'npm run start'],
		['a server package', { start: 'node .' }, { express: '5.0.0' }, 'npm run start'],
		['another script that serves', { start: 'npm run dev', dev: 'vite --host' }, {}, 'npm run start'],
		['a later script that serves', { start: 'node cli.js', dev: 'webpack serve' }, {}, 'npm run dev'],
		['only a build before a tool', { start: 'vite build && node cli.js' }, {}, null],
		['a script named serve that is a tool', { start: 'npm run serve', serve: 'node job.js' }, {}, null],
		['a script that deploys', { preview: 'wrangler deploy --env preview' }, {}, null],
		['a hook that deploys', { start: 'vite', prestart: 'npm run ship', ship: 'firebase deploy' }, {}, null],
		['scripts that run each other', { start: 'npm run dev', dev: 'npm run start' }, {}, null],
	]) {
		it(`starts ${expected ?? 'nothing'} for ${what}`, async () => {
			const app = await detect({ 'package.json': manifest(scripts, dependencies) }, ['a.js']);

			assert.equal(app.start, expected);
		});
	}

	it('never runs a build that acts outside this computer, and names it', async () => {
		const scripts = { build: 'prisma migrate deploy && next build', start: 'next start' };
		const app = await detect({ 'package.json': manifest(scripts) }, ['a.js']);

		assert.deepEqual([app.build, app.refused, app.start], [null, 'npm run build', 'npm run start']);
		assert.equal(
			(await detect({ 'package.json': manifest({ build: 'rm -rf dist && vite build' }) }, ['a.js'])).refused,
			null,
		);
	});

	it('goes on to the next project when a manifest is not valid JSON', async () => {
		const files = { 'package.json': manifest({ start: 'next start' }), 'fixtures/bad/package.json': '{ "a": ' };

		assert.equal((await detect(files, ['fixtures/bad/a.js'])).dir, '');
	});

	it('returns null when there is nothing to serve', async () => {
		assert.equal(await detect({ 'src/lib.rs': '' }, ['src/lib.rs']), null);
	});
});

describe('outwardScript', () => {
	const own = manifest({ ship: 'vercel deploy', test: 'npm run ship', build: 'vite build', preview: 'npm run ship' });
	const workspace = manifest({ release: 'npm publish', build: 'tsc' });

	for (const command of [
		'npm run ship',
		'npm --silent run ship',
		'npm --prefix . run ship',
		'npm run --workspace web ship',
		'npm run -- ship',
		'npm run "ship"',
		'npm t',
		'pnpm --filter web ship',
		'pnpm -r run ship',
		'yarn workspace web ship',
		'yarn workspaces foreach -A run ship',
		'node --run ship',
		'node --run=ship',
		'/usr/local/bin/npm run ship',
		'npm run build -- --mode x && npm run ship',
		'concurrently "npm run build -- -w" "npm run ship"',
	]) {
		it(`finds the script that \`${command}\` runs`, () => {
			assert.match(outwardScript(command, own) ?? 'none', /^(?:ship|test)$/);
		});
	}

	for (const command of [
		'npm run build',
		'npm run build -- --mode preview',
		'npm-run-all build',
		'node ship',
		'npm run constructor',
	]) {
		it(`allows \`${command}\``, () => {
			assert.equal(outwardScript(command, own), null);
		});
	}

	for (const command of ['npm run release -w web', 'pnpm -C web release', 'cd web && npm run release']) {
		it(`looks for the script of \`${command}\` in the other projects`, () => {
			assert.equal(
				outwardScript(command, own, () => [workspace]),
				'release',
			);
		});
	}

	it('follows a script into another project', () => {
		const root = manifest({ build: 'npm run release --workspaces' });

		assert.equal(
			outwardScript('npm run build', root, () => [workspace]),
			'build',
		);
	});

	it('leaves the other projects alone when a command runs only this one', () => {
		const others = () => assert.fail('the other projects were read');

		assert.equal(outwardScript('npm run build -- --dir web', own, others), null);
	});

	it('checks the hooks of an install, unless it is told to run none', () => {
		const hooked = manifest({ prepare: 'npm run ship', ship: 'gh release create' });

		assert.equal(outwardScript('npm ci', hooked), 'prepare');
		assert.equal(outwardScript('yarn', hooked), 'prepare');
		assert.equal(outwardScript('npm ci --ignore-scripts', hooked), null);
		assert.equal(outwardScript('npm ci --ignore-scripts && npm install', hooked), 'prepare');
	});
});

describe('completeApp', () => {
	it('installs where the commands run when no application was found', () => {
		const app = completeApp(null, { dir: 'packages/go', build: 'go build' });

		assert.equal(app.kind, 'none');
		assert.equal(app.installDir, 'packages/go');
		assert.equal(completeApp(null).dir, '');
	});

	it('keeps what was found, except for what replaces it', () => {
		const app = completeApp({ kind: 'node', dir: 'web', installDir: '', start: 'x' }, { start: null });

		assert.deepEqual([app.kind, app.dir, app.installDir, app.start], ['node', 'web', '', null]);
	});

	it('serves a folder itself in place of the command that was found', () => {
		const { start, outputDir, isServed, serve } = completeApp({ kind: 'node', start: 'vite' }, { serve: 'dist' });

		assert.deepEqual([start, outputDir, isServed, serve], [null, 'dist', true, undefined]);
	});
});

describe('findProject', () => {
	it('names the project that most changed files belong to', () => {
		const paths = ['go.mod', 'packages/go/go.mod', 'packages/net/App.csproj', 'readme.md'];
		const changed = ['packages/go/a/b.go', 'packages/go/c.go', 'packages/net/A.cs', 'readme.md'];

		assert.deepEqual(findProject({ paths, changed }), { dir: 'packages/go', file: 'go.mod' });
	});

	it('returns null when no file marks a project', () => {
		assert.equal(findProject({ paths: ['a.txt'], changed: ['a.txt'] }), null);
	});
});
