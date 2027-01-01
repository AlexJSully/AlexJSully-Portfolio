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

/** A command that holds what a caller has in their code. */
const runs = (code) => ({ command: `node use.mjs ${code}` });

const at = (name, signature, line) => ({ name, signature, file: 'api.ts', lines: [line, line] });

const OPTION = {
	covers: ['read'],
	where: 'Options of `detect`',
	notice: 'build',
	find: 'format',
	use: '',
	calls: { before: "detect(path, { format: 'a' })", after: 'detect(path)' },
	affects: 'Callers that give a format.[^code]',
	action: 'Leave the format out.[^code]',
	ifNothing: 'It is not a parameter any more.',
	outcome: { unchanged: runs('format'), edited: runs('') },
	what: 'Named the format.',
	before: at('format', 'format?: string', 1),
};
const RENAMED = {
	...OPTION,
	find: 'load',
	use: 'loadGuide',
	calls: { before: "load('a')", after: "loadGuide('a')" },
	outcome: { unchanged: runs('load'), edited: runs('loadGuide') },
	before: at('load', 'load(path: string)', 2),
	after: at('loadGuide', 'loadGuide(path: string)', 2),
};
/** The same call with another result. */
const RESULT = {
	...OPTION,
	notice: 'result',
	impact: 'behaviour',
	find: 'save()',
	use: undefined,
	calls: { before: 'save()' },
	outcome: { unchanged: runs('save()') },
	before: at('save', 'save()', 3),
	after: at('save', 'save()', 3),
};
const SAFE = { covers: ['read'], where: 'Files', notice: 'safe', what: 'Reads a guide.' };

/** An entry whose code nobody can run here. */
const NOT_RUN = { outcome: { notRun: 'It needs a server of its own.' } };

/** Contracts that are no function: what each is, its file, its line on both commits, and what a caller writes. */
const OTHER_KINDS = [
	[
		'a property of a component',
		'Card.tsx',
		'isWide?: boolean;',
		"size?: 'wide' | 'narrow';",
		{
			where: 'Properties of `Card`',
			find: 'isWide',
			use: 'size',
			calls: { before: '<Card isWide />', after: '<Card size="wide" />' },
		},
	],
	[
		'an address of a service',
		'routes.py',
		'@get("/v1/guides")',
		'@get("/v2/guides")',
		{
			where: 'Requests for guides',
			notice: 'run',
			find: '/v1/guides',
			use: '/v2/guides',
			calls: {
				before: 'GET /v1/guides\n200 [{ "id": 1 }]',
				after: 'GET /v2/guides\n200 { "items": [{ "id": 1 }] }',
			},
		},
	],
	[
		'an option of a command',
		'main.go',
		'flag.String("out-dir", "", "")',
		'flag.String("output", "", "")',
		{
			where: 'Options of `guide build`',
			notice: 'run',
			find: '--out-dir',
			use: '--output',
			calls: { before: 'guide build --out-dir site', after: 'guide build --output site' },
		},
	],
	[
		'a setting',
		'settings.rs',
		'cache_minutes: u32,',
		'cache_seconds: u32,',
		{
			where: 'The file `guide.toml`',
			notice: 'silent',
			find: 'cache_minutes',
			use: 'cache_seconds',
			calls: { before: 'cache_minutes = 5', after: 'cache_seconds = 300' },
		},
	],
];

/** Returns the problems of a contract with some entries, without the path that each starts with. */
async function problemsOf(entries, more = {}) {
	const check = new Checker();

	await contract.check(check, { summary: 'It is renamed.[^code]', entries }, 'contract', {
		files: [{ path: 'api.ts', status: 'modified', patch: PATCH }],
		getFile: async (side, path) => FILES[`${side}:${path}`] ?? null,
		behaviours: ['read'],
		publicChanges: [],
		...more,
	});

	return check.problems.map((problem) => problem.replace(/^contract\.(?:entries\[0\]\.)?/, ''));
}

/** Checks that one entry has exactly one problem. A safe one stands beside an edit, because it is refused by itself. */
async function assertProblem(entry, expected, more) {
	const problems = await problemsOf([entry, ...(entry.notice === 'safe' ? [OPTION] : [])], more);

	assert.equal(problems.length, 1, problems.join('\n'));
	assert.match(problems[0], expected);
}

describe('contract', () => {
	it('refuses a contract that asks nothing of anyone, and something new that nobody has to give', async () => {
		const kept = { ...SAFE, before: RESULT.before, after: RESULT.after };

		assert.deepEqual(await problemsOf([kept, OPTION]), []);
		assert.deepEqual(await problemsOf([kept, kept]), [
			'entries: ask nothing of anyone, so there is no contract to show; remove these names from `change.publicChanges`, or give `skip` with that reason',
		]);
		await assertProblem({ ...SAFE, after: RENAMED.after }, /is new and safe, so nobody uses it yet/);
	});

	it('takes what is removed, renamed, changed and new', async () => {
		const changed = {
			...OPTION,
			before: at('detect', 'detect(path: string, format?: string)', 1),
			after: at('detect', 'detect(path: string)', 1),
		};
		const added = { ...RENAMED, before: undefined };

		assert.deepEqual(await problemsOf([OPTION, RENAMED, changed, RESULT, added]), []);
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

		const other = { ...OPTION, before: at('path', 'path: string', 1) };

		await assertProblem(other, /stillThere: is missing: "path" is still in api\.ts on the head/);
		assert.deepEqual(await problemsOf([{ ...other, stillThere: 'The other parameter.' }]), []);
	});

	it('looks for the old name in the file that a moved one became', async () => {
		const moved = (contents, patch) => ({
			files: [{ path: 'lib/new.ts', previousPath: 'api.ts', status: 'renamed', patch }],
			getFile: async (side, path) => (side === 'base' ? FILES[`base:${path}`] : contents[path]) ?? null,
		});
		const gone = {
			...RENAMED,
			after: undefined,
			use: undefined,
			calls: { before: "load('a')", after: '' },
			outcome: { unchanged: runs('load'), edited: runs('') },
		};

		await assertProblem(
			gone,
			/stillThere: is missing: "load" is still in lib\/new\.ts on the head/,
			moved({ 'lib/new.ts': FILES['base:api.ts'] }, ''),
		);
		await assertProblem(
			{
				...gone,
				...NOT_RUN,
				before: at('save', 'save()', 3),
				find: 'save',
				calls: { before: 'save()', after: '' },
			},
			/before: "save" is not on a line there that the pull request removes/,
			moved({ 'lib/new.ts': FILES['head:api.ts'] }, PATCH),
		);
		assert.deepEqual(await problemsOf([gone], moved({ 'lib/new.ts': FILES['head:api.ts'] }, PATCH)), []);
	});

	it('refuses the calls of an entry that is safe, because nobody has to edit one', async () => {
		await assertProblem(
			{ ...SAFE, before: RESULT.before, after: RESULT.after, calls: OPTION.calls },
			/calls: is for code that has to change or gives another result; leave it out of a safe entry/,
		);
	});

	it('takes something removed or renamed for safe only with the line that still takes the old name', async () => {
		const safe = { ...SAFE, before: RENAMED.before, after: RENAMED.after };
		const from = (file, first, last) => ({ ...safe, stillWorks: { file, lines: [first, last] } });

		await assertProblem(safe, /notice: "load" is gone, so this breaks callers/);
		await assertProblem({ ...SAFE, before: OPTION.before }, /notice: "format" is gone/);
		await assertProblem(from('old.ts', 1, 1), /stillWorks: the old name "load" does not stand in these lines/);
		await assertProblem(from('long.ts', 1, 60), /stillWorks\.lines: may hold 40 lines/);
		assert.deepEqual(await problemsOf([from('old.ts', 2, 2), OPTION]), []);
	});

	it('checks where an old name still works in every entry, and takes that only for a name that is gone', async () => {
		const from = (first) => ({ file: 'old.ts', lines: [first, first] });

		await assertProblem(
			{ ...RENAMED, notice: 'run', stillWorks: from(1) },
			/stillWorks: the old name "load" does not stand/,
		);
		assert.deepEqual(await problemsOf([{ ...RENAMED, notice: 'run', stillWorks: from(2) }]), []);
		await assertProblem(
			{ ...RESULT, stillWorks: from(2) },
			/stillWorks: is for an old name that is gone; leave it out/,
		);
	});

	it('asks for the code of a caller before and after, and for what then happens, unless it is safe', async () => {
		for (const notice of ['silent', 'run', 'build']) {
			for (const field of ['find', 'affects', 'action', 'ifNothing']) {
				await assertProblem({ ...OPTION, ...NOT_RUN, notice, [field]: '' }, new RegExp(`${field}: needs text`));
			}

			await assertProblem({ ...OPTION, notice, calls: undefined }, /calls\.before: needs text/);
		}

		await assertProblem({ ...OPTION, what: '' }, /what: needs text/);
		await assertProblem({ ...OPTION, where: undefined }, /where: needs text/);
	});

	it('takes no code after only where the whole line goes', async () => {
		assert.deepEqual(await problemsOf([{ ...OPTION, calls: { before: "format = 'a'", after: '' } }]), []);
		await assertProblem(
			{ ...RENAMED, calls: { before: "load('a')", after: '' } },
			/calls\.after: needs the code with `use`; it is empty only when the whole of `before` goes/,
		);
	});

	it('refuses code that does not show the edit', async () => {
		const edited = (before, after, more) => ({ ...RENAMED, ...NOT_RUN, calls: { before, after }, ...more });

		await assertProblem(edited("read('a')", "loadGuide('a')"), /find: "load" does not stand in `calls\.before`/);
		await assertProblem(edited("load('a')", "load(loadGuide('a'))"), /find: "load" is still in `calls\.after`/);
		await assertProblem(edited("load('a')", "read('a')"), /use: "loadGuide" does not stand in `calls\.after`/);
		await assertProblem(edited("load('a')", "load('a')"), /calls\.after: is the same as `before`/);
		assert.deepEqual(
			await problemsOf([edited("load('a')", "loadGuide(load('a'))", { use: "loadGuide(load('a'))" })]),
			[],
		);
	});

	it('refuses a replacement that the head commit does not have, however it is spelled there', async () => {
		const using = (use) => ({ ...RENAMED, ...NOT_RUN, use, calls: { before: "load('a')", after: `${use}('a')` } });

		await assertProblem(using('loadGiude'), /use: holds loadGiude, which the head commit does not have/);
		assert.deepEqual(await problemsOf([using('load_guide')]), []);
		assert.deepEqual(await problemsOf([using('await loadGuide')]), []);
	});

	it('refuses what comes out of a call, because nobody ran it', async () => {
		assert.deepEqual(await problemsOf([RESULT]), []);
		await assertProblem(
			{ ...RESULT, calls: { before: 'save() // 1 file', after: 'save() // 2 files' } },
			/calls\.after: is for code that has to change\. The same call stays, and what it gives is never typed/,
		);
	});

	it('asks of a result that differs whether it breaks anyone, who that is, and what to do', async () => {
		for (const field of ['affects', 'action']) {
			await assertProblem({ ...RESULT, [field]: undefined }, new RegExp(`${field}: needs text`));
			await assertProblem({ ...RESULT, [field]: 'Everyone.' }, new RegExp(`${field}: ends without a source`));
		}

		for (const impact of [undefined, 'silent']) {
			await assertProblem({ ...RESULT, impact }, /impact: must be one of breaking, behaviour, improvement/);
		}

		await assertProblem({ ...OPTION, impact: 'improvement' }, /impact: is `breaking` when code has to change/);
		assert.deepEqual(await problemsOf([{ ...OPTION, impact: 'breaking' }]), []);
	});

	it('asks how to record what comes out, or why nothing can run it', async () => {
		await assertProblem({ ...RESULT, outcome: undefined }, /outcome: is missing/);
		assert.deepEqual(await problemsOf([{ ...RESULT, ...NOT_RUN }]), []);
	});

	it('checks the services and the files that the code of a caller needs', async () => {
		const check = new Checker();
		const form = { summary: 'x.[^code]', services: [{ name: '' }], files: [{ path: '/a', text: '' }] };

		await contract.check(check, { ...form, entries: [OPTION] }, 'contract', {
			files: [{ path: 'api.ts', status: 'modified', patch: PATCH }],
			getFile: async (side, path) => FILES[`${side}:${path}`] ?? null,
			behaviours: ['read'],
		});
		assert.ok(check.problems.some((problem) => problem.startsWith('contract.services[0].name')));
		assert.ok(!check.problems.some((problem) => problem.includes('is not a known field')));
		assert.ok(check.problems.some((problem) => problem.startsWith('contract.files[0].path')));
	});

	it('refuses the same result for something that is gone, and another use for the same call', async () => {
		await assertProblem(
			{
				...RENAMED,
				notice: 'result',
				impact: 'behaviour',
				use: undefined,
				calls: { before: "load('a')" },
				outcome: { unchanged: runs('load') },
			},
			/notice: "load" is gone/,
		);
		await assertProblem({ ...RESULT, use: 'save()' }, /use: is for code that has to change/);
	});

	it('says what to give in place of the fields of an earlier form', async () => {
		const problems = await problemsOf([{ ...OPTION, notice: undefined, effect: 'breaks' }]);

		assert.equal(problems.length, 2);
		assert.match(problems[0], /effect: is not a known field; the fields are .*notice, find, use/);
		assert.match(problems[1], /notice: must be one of silent, run, build, result, safe/);
	});

	it('wants an entry for each thing that the change names, and nothing that is unknown', async () => {
		const more = { publicChanges: ['format', 'loadGuide', 'load', 'save'] };

		assert.deepEqual(await problemsOf([OPTION, RENAMED], more), [
			'entries: have none for "save", which `change.publicChanges` names',
		]);
		await assertProblem(SAFE, /needs `before`, `after`, or both/);
	});

	for (const [kind, file, removed, added, entry] of OTHER_KINDS) {
		it(`takes ${kind}, and refuses it once its new code does not have the replacement`, async () => {
			const definition = (line) => ({ name: line, signature: line, file, lines: [1, 1] });
			const whole = { ...OPTION, ...NOT_RUN, ...entry, before: definition(removed), after: definition(added) };
			const more = {
				files: [{ path: file, status: 'modified', patch: `@@ -1 +1 @@\n-${removed}\n+${added}` }],
				getFile: async (side, path) => (path === file ? { base: removed, head: added }[side] : null),
			};

			assert.deepEqual(await problemsOf([whole], more), []);
			assert.notDeepEqual(
				await problemsOf([{ ...whole, calls: { ...whole.calls, after: 'something else' } }], more),
				[],
			);
		});
	}

	it('finds names that hold signs, such as an option or an address', async () => {
		const files = { 'base:cli.md': '--no-color  Off\nGET /users/{id}\n', 'head:cli.md': '--no-colour  Off\n' };
		const more = { files: [], getFile: async (side, path) => files[`${side}:${path}`] ?? null };
		const gone = (name, line) => ({
			...OPTION,
			...NOT_RUN,
			find: name,
			calls: { before: `x ${name} y`, after: 'x y' },
			before: { name, signature: name, file: 'cli.md', lines: [line, line] },
		});

		assert.deepEqual(await problemsOf([gone('--no-color', 1), gone('/users/{id}', 2)], more), []);
	});
});
