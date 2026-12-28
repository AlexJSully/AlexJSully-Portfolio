import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Checker } from './checker.mjs';
import { contract } from './contract.mjs';

/** The files of both commits. `detect` loses an option, `load` is renamed, and `save` stays as it is. */
const FILES = {
	'base:api.ts':
		'export function detect(path: string, format?: string) {}\nexport function load(path: string) {}\nexport function save() {}\n',
	'head:api.ts':
		'export function detect(path: string) {}\nexport function loadGuide(path: string) {}\nexport function save() {}\n',
	'head:old.ts': '/** The old name. */\nexport const load = loadGuide;\n',
	'head:long.ts': 'load\n'.repeat(60),
};

const PATCH = `@@ -1,3 +1,3 @@
-export function detect(path: string, format?: string) {}
-export function load(path: string) {}
+export function detect(path: string) {}
+export function loadGuide(path: string) {}
 export function save() {}`;

const at = (name, signature, line) => ({ name, signature, file: 'api.ts', lines: [line, line] });

const READER = {
	where: 'Options of `detect`',
	what: 'Names the format.',
	ifYou: 'give `detect` a format',
	ifNothing: 'It is ignored.',
};
const OPTION = {
	...READER,
	covers: ['read'],
	effect: 'breaks',
	before: at('format', 'format?: string', 1),
	action: 'Leave it out.',
};
const RENAMED = {
	...READER,
	covers: ['read'],
	effect: 'breaks',
	before: at('load', 'load(path: string)', 2),
	after: at('loadGuide', 'loadGuide(path: string)', 2),
	action: 'Call `loadGuide`.',
};

/** Returns the problems of a contract with some entries, without the path that each starts with. */
async function problemsOf(entries, more = {}) {
	const check = new Checker();

	await contract.check(check, { summary: 'x', entries }, 'contract', {
		files: [{ path: 'api.ts', status: 'modified', patch: PATCH }],
		getFile: async (side, path) => FILES[`${side}:${path}`] ?? null,
		behaviours: ['read'],
		publicChanges: [],
		...more,
	});

	return check.problems.map((problem) => problem.replace(/^contract\.(?:entries\[0\]\.)?/, ''));
}

/** Checks that one entry has exactly one problem. */
async function assertProblem(entry, expected, more) {
	const problems = await problemsOf([entry], more);

	assert.equal(problems.length, 1, problems.join('\n'));
	assert.match(problems[0], expected);
}

describe('contract', () => {
	it('takes what is removed, renamed, changed and new', async () => {
		const changed = {
			...RENAMED,
			before: at('detect', 'detect(path: string, format?: string)', 1),
			after: at('detect', 'detect(path: string)', 1),
		};
		const added = {
			covers: ['read'],
			where: 'Files',
			what: 'Reads a guide.',
			effect: 'safe',
			after: at('loadGuide', 'loadGuide(path: string)', 2),
		};

		assert.deepEqual(await problemsOf([OPTION, RENAMED, changed, added]), []);
	});

	it('refuses a name or a signature that does not stand in its lines on that commit', async () => {
		await assertProblem(
			{ ...RENAMED, before: at('load', 'load(path: string)', 1) },
			/before\.name: "load" does not/,
		);
		// `load` is only a part of `loadGuide`.
		await assertProblem({ ...RENAMED, after: at('load', 'path: string', 2) }, /after\.name: "load" does not/);
		await assertProblem(
			{ ...RENAMED, before: at('load', 'load(path: string, depth: number)', 2) },
			/before\.signature: holds depth, number, which the lines do not/,
		);
		await assertProblem({ ...RENAMED, after: { ...RENAMED.after, lines: [2, 9] } }, /after\.lines: ends at 9, but/);
	});

	it('refuses something removed that the pull request does not remove, or that is still there', async () => {
		await assertProblem(
			{ ...OPTION, before: at('save', 'save()', 3) },
			/before: "save" is not on a line there that the pull request removes/,
		);

		const other = { before: at('path', 'path: string', 1) };

		await assertProblem({ ...OPTION, ...other }, /stillThere: is missing: "path" is still in api\.ts on the head/);
		assert.deepEqual(await problemsOf([{ ...OPTION, ...other, stillThere: 'The other parameter.' }]), []);
	});

	it('takes something removed or renamed for safe only with the line that still takes the old name', async () => {
		const safe = { ...RENAMED, effect: 'safe' };
		const from = (file, first, last) => ({ ...safe, stillWorks: { file, lines: [first, last] } });

		await assertProblem(safe, /effect: "load" is gone, so this breaks callers/);
		await assertProblem({ ...OPTION, effect: 'safe' }, /effect: "format" is gone/);
		await assertProblem(from('old.ts', 1, 1), /stillWorks: the old name "load" does not stand in these lines/);
		await assertProblem(from('long.ts', 1, 60), /stillWorks\.lines: may hold 40 lines/);
		assert.deepEqual(await problemsOf([from('old.ts', 2, 2)]), []);
	});

	it('asks who is affected, what then happens and what to do, unless it is safe', async () => {
		const same = { ...OPTION, before: at('save', 'save()', 3), after: at('save', 'save()', 3) };

		for (const effect of ['breaks', 'differs']) {
			for (const field of ['ifYou', 'ifNothing', 'action']) {
				await assertProblem({ ...same, effect, [field]: '' }, new RegExp(`${field}: needs text`));
			}
		}

		await assertProblem({ ...same, effect: 'safe', what: '' }, /what: needs text/);
		await assertProblem({ ...same, where: undefined }, /where: needs text/);
		assert.deepEqual(
			await problemsOf([{ ...same, effect: 'safe', ifYou: undefined, ifNothing: undefined, action: undefined }]),
			[],
		);
	});

	it('refuses to say who is affected with a name alone, or with the words that the page adds', async () => {
		await assertProblem({ ...OPTION, ifYou: '`format`' }, /ifYou: is only a name/);
		await assertProblem({ ...OPTION, ifYou: 'format' }, /ifYou: is only a name/);
		await assertProblem({ ...OPTION, ifYou: 'If you give a format' }, /ifYou: goes on from "If you"/);
		await assertProblem({ ...OPTION, ifYou: 'you give a format' }, /ifYou: goes on from "If you"/);
	});

	it('wants an entry for each thing that the change names, and nothing that is unknown', async () => {
		const more = { publicChanges: ['format', 'loadGuide', 'load', 'save'] };

		assert.deepEqual(await problemsOf([OPTION, RENAMED], more), [
			'entries: have none for "save", which `change.publicChanges` names',
		]);
		await assertProblem({ ...OPTION, effect: 'bad' }, /effect: must be one of breaks, differs, safe/);
		await assertProblem({ ...READER, covers: ['read'], effect: 'safe' }, /needs `before`, `after`, or both/);
	});

	it('finds names that hold signs, such as an option or an address', async () => {
		const files = { 'base:cli.md': '--no-color  Off\nGET /users/{id}\n', 'head:cli.md': '--no-colour  Off\n' };
		const more = { files: [], getFile: async (side, path) => files[`${side}:${path}`] ?? null };
		const gone = (name, line) => ({
			...OPTION,
			before: { name, signature: name, file: 'cli.md', lines: [line, line] },
		});

		assert.deepEqual(await problemsOf([gone('--no-color', 1), gone('/users/{id}', 2)], more), []);
	});
});
