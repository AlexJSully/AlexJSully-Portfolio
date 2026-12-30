import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { MOST_CODE, canColour, findSyntax, readWords } from './colour-code.mjs';

const CODE = "/* one\n\tconst two */\n\tconst three = 'é' + 4;\n";

let dir;

before(() => {
	assert.ok(canColour(), 'run `create-pr-artifacts.mjs setup --yes` before these tests');
	dir = realpathSync(mkdtempSync(join(tmpdir(), 'colour-code-')));
});

after(() => rmSync(dir, { recursive: true }));

/** Returns each word that was found with its kind. */
const saidOf = (text, words) => words.map(([from, to, kind]) => [text.slice(from, to), kind]);

/** Starts a program of a test in place of the one that finds the words. */
function readWith(source, files, options = {}) {
	const worker = join(dir, 'worker.mjs');

	writeFileSync(worker, source);

	return readWords(files, dir, { ...options, worker });
}

describe('readWords', () => {
	it('knows the language from the name of a file, and leaves one that it does not know plain', async () => {
		const files = ['src/a.ts', 'Dockerfile', 'notes.unknown', 'typescript'].map((path) => ({ path, text: CODE }));
		const { words, problems } = await readWords(files, dir);

		assert.deepEqual(problems, []);
		assert.deepEqual(saidOf(CODE, words[0]), [
			['/* one\n\tconst two */', 'comment'],
			['const', 'keyword'],
			["'é'", 'string'],
			['4', 'number'],
		]);
		assert.ok(words[1].length > 0);
		assert.deepEqual(words.slice(2), [[], []]);
		assert.deepEqual(
			readdirSync(dir).filter((name) => name.endsWith('.json')),
			[],
		);
	});

	it('runs without the environment, and cannot read, write or start anything else', async () => {
		const secret = join(dir, 'secret.txt');

		writeFileSync(secret, 'secret');

		const attempts = {
			environment: `if (Object.keys(process.env).some((name) => !name.startsWith('__'))) throw new Error('has ' + Object.keys(process.env))`,
			read: `import { readFileSync } from 'node:fs'; readFileSync(${JSON.stringify(secret)})`,
			write: `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(dir, 'written.txt'))}, 'x')`,
			start: `import { execFileSync } from 'node:child_process'; execFileSync(process.execPath, ['--version'])`,
		};
		const outcomes = {};

		for (const [name, source] of Object.entries(attempts)) {
			const { problems } = await readWith(`${source};\nconsole.log('[]');`, [{ path: 'a.ts', text: 'x' }]);

			outcomes[name] = problems.length;
		}

		assert.deepEqual(outcomes, { environment: 0, read: 1, write: 1, start: 1 });
		assert.ok(!existsSync(join(dir, 'written.txt')));
	});

	it('stops at a file that takes long, leaves it plain, and goes on with the others', async () => {
		const source = `import { readFileSync } from 'node:fs';
for (const { path } of JSON.parse(readFileSync(process.argv[3], 'utf8'))) {
	while (path === 'slow.ts');
	process.stdout.write('[[0,1,"keyword"]]\\n');
}`;
		const files = ['a.ts', 'slow.ts', 'b.ts'].map((path) => ({ path, text: 'x' }));
		const { words, problems } = await readWith(source, files, { timeoutMs: 700 });

		assert.deepEqual(words, [[[0, 1, 'keyword']], null, [[0, 1, 'keyword']]]);
		assert.deepEqual(problems, ['slow.ts: it took more than 0.7 seconds']);
	});

	it('keeps the words of a file that was finished before the next one ended the process', async () => {
		const long = 'const a = 1;\n'.repeat(12_000);
		const source = readFileSync(join(import.meta.dirname, 'colour-worker.mjs'), 'utf8').replace(
			'const language = languageOf(path, library);',
			"if (path === 'bad.ts') { process.abort(); }\n$&",
		);
		const { words, problems } = await readWith(source, [
			{ path: 'long.ts', text: long },
			{ path: 'bad.ts', text: CODE },
			{ path: 'last.ts', text: CODE },
		]);

		assert.deepEqual(
			words.map((found) => found && found.length > 0),
			[true, null, true],
		);
		assert.equal(problems.length, 1);
		assert.match(problems[0], /^bad\.ts: /);
	});

	it('gives up after three problems, and names what it did not try', async () => {
		const files = ['a.ts', 'b.ts', 'c.ts', 'd.ts'].map((path) => ({ path, text: 'x' }));
		const { words, problems } = await readWith('throw new Error("broken");', files);

		assert.deepEqual(words, [null, null, null, null]);
		assert.equal(problems.length, 4);
		assert.match(problems[0], /^a\.ts: the process ended with 1: /);
		assert.equal(problems[3], 'd.ts: not tried after 3 problems');
	});

	it('leaves a very large file plain', async () => {
		const { words, problems } = await readWords([{ path: 'a.ts', text: 'x'.repeat(MOST_CODE + 1) }], dir);

		assert.deepEqual(words, [null]);
		assert.deepEqual(problems, [`a.ts is larger than ${MOST_CODE} characters`]);
	});
});

describe('findSyntax', () => {
	const services = () => ({ dir, getFile: async (side, path) => (path === 'a.ts' ? CODE : null) });

	it('colours lines as the whole file reads them, wherever their indentation is', async () => {
		const place = { path: 'a.ts', side: 'head' };
		const wanted = [
			{ key: 'inside', ...place, line: 2, text: 'const two */' },
			{ key: 'both', ...place, line: 2, text: "    const two */\n    const three = 'é' + 4;" },
		];
		const { syntax } = await findSyntax(wanted, services());

		assert.deepEqual(syntax, {
			inside: '0+12comment',
			both: '4+12comment 21+5keyword 35+3string 41+1number',
		});
	});

	it('leaves a line plain that is not the one of the file, and code of a file that is not there', async () => {
		const wanted = [
			{ key: 'hidden', path: 'a.ts', side: 'head', line: 3, text: "const three = '[hidden]' + 4;" },
			{ key: 'gone', path: 'b.ts', side: 'head', line: 1, text: 'const a = 1;' },
			{ key: 'plain', path: 'a.unknown', text: 'const a = 1;' },
		];

		assert.deepEqual(await findSyntax(wanted, services()), { syntax: {}, problems: [] });
	});

	it('colours a line of code that is in no file as a line of the text that it is from', async () => {
		const wanted = [{ key: 'json', path: 'body.json', within: '{\n"a": 1\n}', line: 2, text: '"a": 1' }];

		assert.deepEqual((await findSyntax(wanted, services())).syntax, { json: '0+3attribute 5+1number' });
	});
});
