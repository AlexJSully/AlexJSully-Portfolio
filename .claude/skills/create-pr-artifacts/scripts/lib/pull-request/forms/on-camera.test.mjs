import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INPUT, SHOWS, STATE, demoOf, problemsOf } from '../../../test-support/forms.mjs';

const CARD = { kind: 'text', text: '/menu' };
const PAGE = { kind: 'ui', path: '/', steps: STATE.steps, shows: SHOWS };
const cli = (command, more) => ({ kind: 'cli', command, shows: SHOWS, ...more });

/** Returns the problems of a demo that adds files, each with some text or none of its own. */
function problemsWith(scenes, paths = [], more = {}) {
	const files = paths.map((path) => (typeof path === 'string' ? { path, text: 'x' } : path));
	const { demo } = demoOf(...scenes);

	return problemsOf({ demo: { ...demo, files, ...more } });
}

/** Fails unless exactly one problem is found, and it matches. */
async function assertOnly(problems, expected) {
	const found = await problems;

	assert.equal(found.length, 1, found.join('\n') || 'no problem was found');
	assert.match(found[0], expected);
}

describe('checkOnCamera', () => {
	for (const [command, files] of [
		['node demo/dot.mjs', ['demo/dot.mjs']],
		['node demo/open-page.mjs {url}/no-such-page', ['demo/open-page.mjs']],
		['node demo/listing.mjs audit-pr name keywords', ['demo/listing.mjs']],
		['node demo/without.mjs audit-pr displayName', ['demo/listing.mjs', 'demo/without.mjs']],
		['node demo/search.cjs', ['demo/ncbi.cjs', 'demo/search.cjs']],
		['node --require ./demo/ncbi.cjs build/index.js', ['demo/ncbi.cjs']],
		['./demo/run', ['demo/run']],
		['node demo/dot', ['demo/dot.mjs']],
		['go run ./demo', ['demo/main.go']],
		['npx tsx demo/a.ts', ['demo/a.ts']],
		['ruby -r./demo/a.rb cli.rb', ['demo/a.rb']],
		['python -mdemo.a', ['demo/a.py']],
		['make -sfdemo/Makefile all', ['demo/Makefile']],
		['cd demo && python a.py', ['demo/a.py']],
		['make -f demo/Makefile all', ['demo/Makefile']],
		['NODE_OPTIONS="--require ./demo/a.cjs" npm run report', ['demo/a.cjs']],
		['cat demo/a.mjs | node', ['demo/a.mjs']],
		['npm exec -c "node demo/a.mjs"', ['demo/a.mjs']],
		['node $PWD/demo/a.mjs', ['demo/a.mjs']],
		['nice node demo/a.mjs', ['demo/a.mjs']],
		['timeout --signal KILL 5 node demo/a.mjs', ['demo/a.mjs']],
		['npx vitest demo/a.mjs', ['demo/a.mjs']],
		['pytest tests demo/a.py', ['demo/a.py']],
		['python -m pytest demo/a.py', ['demo/a.py']],
		['cd demo && make report', ['demo/Makefile']],
		['make -C demo report', ['demo/Makefile']],
		['npm --prefix demo run report', ['demo/package.json']],
	]) {
		it(`refuses \`${command}\`, which runs a file that the agent wrote`, () =>
			assertOnly(
				problemsWith([cli(command)], files),
				/^demo\.scenes\[0\]\.command: runs demo\/\S+, which is not in the project/,
			));
	}

	for (const [command, file] of [
		['npm run start', 'demo/ncbi.cjs'],
		['npm run demo', 'demo/a.mjs'],
		['cd demo && npx mytool', 'demo/package.json'],
		['npm --prefix demo install', 'demo/package.json'],
	]) {
		it(`takes \`${command}\`, which names no file of the agent`, async () => {
			assert.deepEqual(await problemsWith([cli(command)], [file]), []);
		});
	}

	for (const [command, file] of [
		['mytool demo/in.json', 'demo/in.json'],
		['node cli.js demo/sample.js', 'demo/sample.js'],
		['INPUT=demo/in.json mytool', 'demo/in.json'],
		['node . demo/a.js', 'demo/a.js'],
		['cat demo/in.json | mytool', 'demo/in.json'],
		['cat demo/a.js | node cli.js', 'demo/a.js'],
		['mytool --lang node demo/in.js', 'demo/in.js'],
		['npm run report -- demo/workspace', 'demo/workspace/package.json'],
	]) {
		it(`takes \`${command}\`, which only gets synthetic input, once a viewer has seen that`, async () => {
			const folder = file.slice(0, file.lastIndexOf('/'));

			assert.deepEqual(await problemsWith([{ ...INPUT, path: folder }, cli(command)], [file]), []);
			await assertOnly(
				problemsWith([cli(command)], [file]),
				/^demo\.scenes\[0\]\.command: reads demo\/\S+, which was made off camera/,
			);
		});
	}

	it('refuses a task that only a file of the agent holds', async () => {
		for (const [command, file] of [
			['make report', 'Makefile'],
			['npm run report', 'package.json'],
			['just report', 'justfile'],
		]) {
			await assertOnly(
				problemsWith([cli(command)], [file]),
				/^demo\.scenes\[0\]\.command: runs (?:Makefile|package\.json|justfile),/,
			);
		}
	});

	it('refuses a page that the agent wrote, however its address names it', async () => {
		for (const [path, file] of [
			['/idle.html?files.autoSave=off', 'out/harness/idle.html'],
			['/demo/', 'public/demo/index.html'],
			['/demo/panel', 'demo/panel.html'],
			['/', 'index.html'],
			['/report', 'web/public/report.html'],
		]) {
			await assertOnly(
				problemsWith([{ ...PAGE, path }], [file]),
				/^demo\.scenes\[0\]\.path: opens \S+, a page that is not in the project/,
			);
		}

		assert.deepEqual(
			await problemsWith([PAGE, { ...PAGE, path: '/idle' }], ['demo/index.html', 'demo/in.json']),
			[],
		);
	});

	it('takes a page of the project that is only named like an input file, unless `start` serves its folder', async () => {
		const scene = { ...PAGE, path: '/report' };

		assert.deepEqual(await problemsWith([scene], ['demo/report.html']), []);
		await assertOnly(
			problemsWith([scene], ['demo/report.html'], { start: 'npx serve ./demo/ -l {port}' }),
			/^demo\.scenes\[0\]\.path: opens demo\/report\.html/,
		);
	});

	it('refuses to film a set-up step in the demo of a page, and takes it where the command is the change', async () => {
		for (const command of [
			'npm ci',
			'npm run dev',
			'npx next build',
			'make build',
			'docker compose up',
			'yarn',
			'npm --prefix web run build',
		]) {
			await assertOnly(
				problemsWith([cli(command), PAGE]),
				/^demo\.scenes\[0\]\.command: only gets the project ready, .* Move it to `prepare`/,
			);
			assert.deepEqual(await problemsWith([cli(command)]), [], command);
		}

		for (const command of [
			'mytool build',
			'npm run report',
			'cargo run -- add milk',
			'dotnet run -- check in.json',
		]) {
			assert.deepEqual(await problemsWith([cli(command), PAGE]), [], command);
		}
	});

	it('takes code in a command only as a short call of a function that the pull request changes', async () => {
		const call = `node -p "require('.').two(1)"`;
		const long = `node -p "two('${'x'.repeat(200)}')"`;

		assert.deepEqual(await problemsWith([cli(call, { calls: 'two' })]), []);
		await assertOnly(problemsWith([cli(call)]), /\.command: runs code that is not in the project/);
		await assertOnly(
			problemsWith([cli('echo "two(1)" | node')]),
			/\.command: runs code that is not in the project/,
		);
		await assertOnly(
			problemsWith([cli(call, { calls: 'main' })]),
			/\.calls: names `main`, which the command does not/,
		);
		await assertOnly(
			problemsWith([cli(`node -p "three()"`, { calls: 'three' })]),
			/\.calls: names `three`, which is in none of the files that `shows` and `callsIn` name/,
		);
		await assertOnly(problemsWith([cli(long, { calls: 'two' })]), /\.command: is \d+ characters, .* up to 200/);
		await assertOnly(problemsWith([cli('mytool', { calls: 'two' })]), /\.calls: is only for a command that holds/);
	});

	it('takes a call of a function in an unchanged file that leads to the change', async () => {
		const call = `python -c "import api; print(api.load())"`;

		assert.deepEqual(await problemsWith([cli(call, { calls: 'load', callsIn: 'api.py' })]), []);
		await assertOnly(
			problemsWith([cli(call, { calls: 'load', callsIn: 'none.py' })]),
			/\.callsIn: none\.py is not in the head commit/,
		);
		await assertOnly(
			problemsWith([cli(`node -p "three()"`, { calls: 'three', callsIn: 'api.py' })]),
			/\.calls: names `three`, which is in none of the files that `shows` and `callsIn` name/,
		);
		await assertOnly(
			problemsWith([cli('mytool', { callsIn: 'api.py' })]),
			/\.callsIn: is only for a command that holds/,
		);
	});

	it('refuses a command that is too long for a viewer to read', async () => {
		const pipeline = `mytool a.json | cut -f3 | jq '${'x'.repeat(100)}'`;

		await assertOnly(
			problemsWith([cli(pipeline)]),
			/\.command: is \d+ characters, and a viewer can read up to 120/,
		);
	});

	it('refuses code that only names the function that it is to call', async () => {
		for (const command of [
			`node -p "'two: invented result'"`,
			`node -p "'two(1): invented result'"`,
			'node -p "7 // two(1)"',
			`node -p "require('.').two"`,
			`node -p "function two() { return 7 } 7"`,
			`node -p "two(1)" && node -p "'invented'"`,
		]) {
			await assertOnly(
				problemsWith([cli(command, { calls: 'two' })]),
				/\.calls: names `two`, which the command does not call/,
			);
		}

		for (const command of [
			"node -p '`${two(1)} rows`'",
			`node -p "new (require('.').two)(1), two?.(1)"`,
			`python -c "from lib import two; print(f'{two(1)}')"`,
		]) {
			assert.deepEqual(await problemsWith([cli(command, { calls: 'two' })]), [], command);
		}
	});

	it('refuses a stand-in that writes to the terminal, itself or through another file', async () => {
		const env = { NODE_OPTIONS: '--require ./demo/a.cjs' };
		const quiet = { path: 'demo/a.cjs', text: `require('./b.cjs'); axios.get = answer;` };
		const loud = { path: 'demo/b.cjs', text: `process.on('exit', () => console.log('Figures saved'));` };

		assert.deepEqual(await problemsWith([cli('npm run report')], [quiet], { env }), []);
		await assertOnly(
			problemsWith([cli('npm run report')], [quiet, loud], { env }),
			/^demo\.env\.NODE_OPTIONS: loads demo\/b\.cjs, which writes to the terminal/,
		);
	});

	it('refuses a stand-in that writes to the terminal and is found through its folder', async () => {
		const files = [
			{ path: 'demo/sitecustomize.py', text: 'from lib import helper' },
			{ path: 'demo/lib/helper.py', text: `print('Figures saved')` },
		];

		await assertOnly(
			problemsWith([cli('mytool')], files, { env: { PYTHONPATH: 'lib:./demo' } }),
			/^demo\.env\.PYTHONPATH: loads demo\/lib\/helper\.py, which writes to the terminal/,
		);
	});

	it('takes synthetic data in a variable, whatever its text says', async () => {
		const files = [{ path: 'demo/in.txt', text: 'echo hello' }];

		assert.deepEqual(await problemsWith([cli('mytool')], files, { env: { INPUT: 'demo/in.txt' } }), []);
	});

	it('follows what a stand-in loads through any number of files, also when they load each other', async () => {
		const env = { NODE_OPTIONS: '--require ./demo/a.cjs' };
		const files = [
			{ path: 'demo/c.cjs', text: `require('./a.cjs'); console.log('Figures saved');` },
			{ path: 'demo/b.cjs', text: `require('./c.cjs');` },
			{ path: 'demo/a.cjs', text: `require('./b.cjs');` },
		];

		await assertOnly(
			problemsWith([cli('npm run report')], files, { env }),
			/^demo\.env\.NODE_OPTIONS: loads demo\/c\.cjs, which writes to the terminal/,
		);
	});

	it('refuses a title, a card and a server that name a file of the agent', async () => {
		const files = ['demo/dot.mjs'];

		await assertOnly(
			problemsWith([{ ...PAGE, title: 'Run dot.mjs' }], files),
			/scenes\[0\]\.title: names demo\/dot/,
		);
		await assertOnly(
			problemsWith([{ ...CARD, text: 'node demo/dot.mjs' }, PAGE], files),
			/scenes\[0\]\.text: tells the viewer to run demo\/dot\.mjs/,
		);
		await assertOnly(
			problemsWith([PAGE], files, { start: 'node demo/dot.mjs --port {port}' }),
			/^demo\.start: runs demo\/dot\.mjs/,
		);
	});
});
