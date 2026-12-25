import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readCommandLine } from './command-line.mjs';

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
		['node < a.mjs', ['node', 'a.mjs']],
		['node . in.js', ['node', '.']],
		['. ./a.sh', ['.', './a.sh']],
		['mytool "a && b" | sort; echo done', ['mytool', 'sort', 'echo']],
		[`bash -lc 'cd x && node "a b.mjs"'`, ['bash', 'node', 'a b.mjs']],
		[String.raw`node a\ b.mjs "say \"hi\""`, ['node', 'a b.mjs']],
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
		]) {
			assert.equal(readCommandLine(line)[0].isInline, true, line);
		}

		assert.equal(readCommandLine('node cli.js -e x')[0].isInline, false);
	});

	it('follows a change of folder, and keeps the variables of each command', () => {
		const [first, second] = readCommandLine('A=1 one; cd sub/dir && B=2 two');

		assert.deepEqual([first.folder, second.folder], ['', 'sub/dir']);
		assert.deepEqual([first.variables, second.variables], [['A=1'], ['B=2']]);
	});
});
