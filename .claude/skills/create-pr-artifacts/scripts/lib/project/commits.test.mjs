import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { run } from '../core/processes/processes.mjs';
import { commitDir, openCommits } from './commits.mjs';

const root = mkdtempSync(join(tmpdir(), 'commits-test-'));

after(() => rmSync(root, { recursive: true, force: true }));

const FILES = {
	'src/a.ts': 'one\nloadAll();\n',
	'src/b.ts': 'loadAllNow();\n',
	'dist/a.js': 'loadAll();\n',
	'.github/ci.yml': 'run: loadAll\n',
	'logo.bin': 'a\0loadAll',
	'README.md': 'See https://docs.example.com/guide, or https://docs.example.com/more/x.\n',
};

/** Creates a run whose commits hold some files, and counts what is asked of GitHub. */
async function setUp(name, { files = FILES, leftOut = {} } = {}) {
	const dir = join(root, name);
	const wrapper = join(root, `${name}-source`, 'octo-app-abc');

	mkdirSync(dir);

	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(wrapper, path)), { recursive: true });
		writeFileSync(join(wrapper, path), text);
	}

	symlinkSync('/etc/hosts', join(wrapper, 'hosts'));

	const archive = join(root, `${name}.tar.gz`);
	const asked = [];

	await run('tar', ['-czf', archive, '-C', dirname(wrapper), 'octo-app-abc']);

	const state = { dir, repo: 'octo/app', baseSha: 'b', headSha: 'h', app: { installDir: '' } };
	const commits = openCommits(state, {
		download: async (_, sha, file) => {
			asked.push(`archive ${sha}`);
			copyFileSync(archive, file);
		},
		list: async () => [...Object.keys(files), ...Object.keys(leftOut), 'hosts'],
		readFile: async (_, path, sha) => {
			asked.push(`${path} ${sha}`);

			return leftOut[path] ?? null;
		},
	});

	return { dir, archive, commits, asked };
}

describe('openCommits', () => {
	it("finds words that stand on their own in the project's own text files", async () => {
		const { commits, dir } = await setUp('search');
		const { places, searched, isComplete } = await commits.search('head', 'loadAll');

		assert.deepEqual(
			places.toSorted((one, other) => one.path.localeCompare(other.path)),
			[
				{ path: '.github/ci.yml', line: 1 },
				{ path: 'src/a.ts', line: 2 },
			],
		);
		assert.equal(searched, 4);
		assert.equal(isComplete, true);
		assert.ok(existsSync(join(commitDir(dir, 'head'), 'src/a.ts')));
	});

	it('finds an address also where it is the start of a longer one, but not as a part of another name', async () => {
		const { commits } = await setUp('search-address');
		const pathsOf = async (address) => (await commits.search('head', address)).places.map(({ path }) => path);

		assert.deepEqual(await pathsOf('https://docs.example.com'), ['README.md']);
		assert.deepEqual(await pathsOf('https://docs.example.com/more'), ['README.md']);
		assert.deepEqual(await pathsOf('https://docs.example.co'), []);
		assert.equal(await commits.hasAddress('head', 'https://docs.example.com/more'), false);
	});

	it("lists the project's own files in one order", async () => {
		const { commits } = await setUp('list');
		const paths = await commits.list('head');

		assert.deepEqual(paths, paths.toSorted());
		assert.ok(paths.includes('src/a.ts') && paths.includes('.github/ci.yml'));
		assert.ok(!paths.some((path) => path.startsWith('dist/')));
	});

	it('downloads a commit once, and not at all when it is there', async () => {
		const { commits, asked, dir, archive } = await setUp('once');

		await Promise.all([commits.search('head', 'one'), commits.search('head', 'two')]);
		assert.deepEqual(
			asked.filter((each) => each.startsWith('archive')),
			['archive h'],
		);

		copyFileSync(archive, join(dir, 'base.tar.gz'));
		writeFileSync(join(dir, 'base.downloaded'), 'b');
		assert.equal((await commits.search('base', 'one')).places.length, 1);
		assert.deepEqual(
			asked.filter((each) => each.startsWith('archive')),
			['archive h'],
		);
		assert.ok(existsSync(join(dir, 'base.tar.gz')));
	});

	it('reads files that an archive leaves out, and says when they are too many', async () => {
		const some = await setUp('left-out', { leftOut: { 'tests/a.ts': 'loadAll();' } });
		const many = Object.fromEntries(Array.from({ length: 51 }, (_, index) => [`tests/${index}.ts`, 'x']));
		const { commits } = await setUp('too-many', { leftOut: many });

		assert.ok((await some.commits.search('head', 'loadAll')).places.some(({ path }) => path === 'tests/a.ts'));
		assert.equal((await commits.search('head', 'loadAll')).isComplete, false);
	});

	it('reads a file from GitHub until the commit is there, and never through a link out of it', async () => {
		const { commits, asked } = await setUp('read', { leftOut: { 'src/a.ts': 'from GitHub' } });

		assert.equal(await commits.getFile('base', 'src/a.ts'), 'from GitHub');
		await commits.search('head', 'one');
		assert.equal(await commits.getFile('head', 'src/a.ts'), FILES['src/a.ts']);
		assert.equal(await commits.getFile('head', 'hosts'), null);
		assert.equal(await commits.getFile('head', 'none.ts'), null);
		assert.ok(!asked.includes('src/a.ts h'));
	});

	it('knows a file only by the exact spelling of its path, whatever the disk does', async () => {
		const { commits } = await setUp('spelling');

		await commits.search('head', 'one');
		assert.equal(await commits.getFile('head', 'SRC/a.ts'), null);
		assert.equal(await commits.getFile('head', 'src/A.ts'), null);
		assert.equal(await commits.getFile('head', 'src/a.ts'), FILES['src/a.ts']);
	});

	it('knows an address of the project or of an installed package, and no part of a longer one', async () => {
		const { commits, dir } = await setUp('address');
		const folder = join(dir, 'base', 'node_modules', '@octo', 'kit');
		const manifest = {
			homepage: 'https://kit.example.com/',
			repository: { url: 'git+https://github.com/octo/kit.git' },
		};

		mkdirSync(folder, { recursive: true });
		writeFileSync(join(folder, 'package.json'), JSON.stringify(manifest));

		for (const [address, isKnown] of [
			['https://docs.example.com/guide', true],
			['https://docs.example.com/guide/', true],
			['https://docs.example.com/more', false],
			['https://docs.example.com/other', false],
			['https://kit.example.com', true],
			['https://github.com/octo/kit', true],
			['https://github.com/octo', false],
		]) {
			assert.equal(await commits.hasAddress('base', address), isKnown, address);
		}

		assert.equal(await commits.hasAddress('head', 'https://kit.example.com'), false);
	});

	it('knows a repository on GitHub in each form that a manifest gives it', async () => {
		const { commits, dir } = await setUp('forms');
		const forms = {
			short: 'octo/short',
			named: 'github:octo/named',
			git: 'git://github.com/octo/git.git',
			ssh: 'git+ssh://git@github.com/octo/ssh.git#main',
			copied: 'git@github.com:octo/copied.git',
		};

		for (const [name, repository] of Object.entries(forms)) {
			const folder = join(dir, 'base', 'node_modules', name);

			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, 'package.json'), JSON.stringify({ repository }));
		}

		for (const name of Object.keys(forms)) {
			assert.equal(await commits.hasAddress('base', `https://github.com/octo/${name}`), true, name);
		}
	});
});
