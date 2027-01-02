import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readCommandLine, shellLine } from './command-line.mjs';

/** Returns every word that a line runs or loads. */
const filesOf = (line) => readCommandLine(line).flatMap(({ files }) => files.map(({ word }) => word));

describe('readCommandLine', () => {
	for (const [line, files] of [
		['node cli.js demo/sample.js', ['node', 'cli.js']],
		['node --env-file demo/.env --no-warnings cli.js', ['node', 'cli.js']],
		['node --require ./a.cjs --import=./b.mjs cli.js', ['node', './a.cjs', './b.mjs', 'cli.js']],
		['npx --yes tsx a.ts in.json', ['npx', 'tsx', 'a.ts']],
		['npm run start -- in.json', ['npm', 'start']],
		['uv run python3.12 -X dev a.py', ['uv', 'python3.12', 'a.py']],
		['python -m tools.load in.csv', ['python', 'tools/load']],
		['go run ./cmd/tool in.json', ['go', './cmd/tool']],
		['A=1 env B=2 timeout 10s ./run.sh in.txt', ['env', 'timeout', './run.sh']],
		['make -f other.mk all', ['make', 'other.mk']],
		['make -sfother.mk all', ['make', 'other.mk']],
		['ruby -W0 -r./a.rb -Ilib b.rb', ['ruby', './a.rb', 'b.rb']],
		['python -Imtools.load in.csv', ['python', 'tools/load']],
		['python -Xdev -W ignore a.py', ['python', 'a.py']],
		['npx -ptsx tsx a.ts', ['npx', 'tsx', 'a.ts']],
		['java -cp lib Main in.txt', ['java', 'Main']],
		['node < a.mjs', ['node', 'a.mjs']],
		['node . in.js', ['node', '.']],
		['. ./a.sh', ['.', './a.sh']],
		['mytool "a && b" | sort; echo done', ['mytool', 'sort', 'echo']],
		[`bash -lc 'cd x && node "a b.mjs"'`, ['bash', 'node', 'a b.mjs']],
		[String.raw`node a\ b.mjs "say \"hi\""`, ['node', 'a b.mjs']],
		['node <a.mjs', ['node', 'a.mjs']],
		['cat a.mjs 2>&1 | node -', ['cat', 'node', 'a.mjs']],
		['cat in.txt | node a.mjs', ['cat', 'node', 'a.mjs']],
		['cat in.txt || node', ['cat', 'node']],
		[
			'node "${PWD}/a.mjs"; node $(pwd)/b.mjs; node $INIT_CWD/c.mjs',
			['node', 'a.mjs', 'node', 'b.mjs', 'node', 'c.mjs'],
		],
		['npx --call "node a.mjs"', ['npx', 'node', 'a.mjs']],
		['nice -n 5 stdbuf -o L node a.mjs', ['nice', 'stdbuf', 'node', 'a.mjs']],
		['timeout --kill-after 5 9 node a.mjs', ['timeout', 'node', 'a.mjs']],
		['npx jest --config a.js -t "adds x" b.js c.js', ['npx', 'jest', 'a.js', 'b.js', 'c.js']],
		['npx playwright test a.spec.ts', ['npx', 'playwright', 'a.spec.ts']],
	]) {
		it(`finds what \`${line}\` runs`, () => {
			assert.deepEqual(filesOf(line), files);
		});
	}

	it('finds code that is written into the command, also for a program that another starts', () => {
		for (const line of [
			`node -e "x()"`,
			'python3 -c "x()"',
			'npx tsx --eval "x()"',
			'deno eval "x()"',
			'ruby -e x',
			'node <<EOF',
			'python -Bc "x()"',
			`perl -e'x()'`,
			'perl -lne "x()" in.txt',
			'node <<< "x()"',
		]) {
			assert.notEqual(readCommandLine(line)[0].code, null, line);
		}

		assert.equal(readCommandLine('node cli.js -e x')[0].code, null);
	});

	for (const [line, code] of [
		[`node -p "two('one(1)') // one(2)"`, "two('') "],
		[`node -p '/* one() */ two("a \\" one()", 7)'`, ' two("", 7)'],
		['node -p \'`one() ${two("one()")}`\'', '` two("") `'],
		[`python -c "two('#') # one()"`, "two('') "],
		[`python -c "print(f'one() {two(1)}')"`, "print(f' two(1) ')"],
		[`ruby -e 'puts "one() #{two(1)}"'`, 'puts " two(1) "'],
		[`lua -e "two(1) -- one()"`, 'two(1) '],
		[`node <<< "two(1)"`, 'two(1)'],
	]) {
		it(`leaves out the comments and the text of \`${line}\``, () => {
			assert.equal(readCommandLine(line)[0].code, code);
		});
	}

	it('reads a quote without an end before many backslashes in time', () => {
		const started = performance.now();

		readCommandLine(`node -e "say('it');x=5'${'\\\\d'.repeat(34)}"`);
		assert.ok(performance.now() - started < 1000);
	});

	it('finds code that is printed into a program', () => {
		assert.equal(readCommandLine('echo "two(1) // one()" | node').at(-1).code, 'two(1) ');
		assert.equal(readCommandLine('echo "two(1)" | node a.mjs').at(-1).code, null);
		assert.equal(readCommandLine('mytool gen | node').at(-1).code, null);
	});

	it('reads a command behind the words of a condition, a loop or a group', () => {
		const names = (line) => readCommandLine(line).map(({ programs }) => programs[0].name);

		assert.deepEqual(names('if one; then two; elif ! three; then four; else five; fi'), [
			'one',
			'two',
			'three',
			'four',
			'five',
			'fi',
		]);
		assert.deepEqual(names('while one; do { two; }; done'), ['one', 'two', '}', 'done']);
	});

	it('goes on with a command on the line after a backslash', () => {
		assert.deepEqual(
			readCommandLine('one a \\\n  b && \\\n  two').map(({ programs }) => programs[0]),
			[
				{ name: 'one', words: ['a', 'b'] },
				{ name: 'two', words: [] },
			],
		);
	});

	it('follows a change of folder, and keeps the variables of each command', () => {
		const [first, second] = readCommandLine('A=1 one; cd sub/dir && B=2 two');

		assert.deepEqual([first.folder, second.folder], ['', 'sub/dir']);
		assert.deepEqual([first.variables, second.variables], [['A=1'], ['B=2']]);
	});

	it('reads the command line that a runner or a shell is handed', () => {
		const names = (line) => readCommandLine(line).flatMap(({ programs }) => programs.map(({ name }) => name));

		for (const line of [
			'eval "two a"',
			'flock -w 5 /tmp/lock two a',
			'find . -name x -exec two {} +',
			"sh <<< 'two a'",
			'echo "two a" | bash',
			"printf 'one\\ntwo a' | sh",
			'echo "$(two a)"',
			'echo "`two a`"',
		]) {
			assert.ok(names(line).includes('two'), line);
		}

		assert.ok(!names("echo '$(two a)'").includes('two'));
	});
});

describe('shellLine', () => {
	it('keeps each word whole when the line is read again', () => {
		const words = ['-c', 'two a; three', "it's", ''];
		const [run] = readCommandLine(shellLine(['one', ...words]));

		assert.deepEqual(run.programs[0], { name: 'one', words });
	});
});
