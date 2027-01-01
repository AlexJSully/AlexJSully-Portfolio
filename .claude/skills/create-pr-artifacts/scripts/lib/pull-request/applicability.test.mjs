import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assess, describeRebuild, kindOf, opensPage, runsCode, settle } from './applicability.mjs';
import { ARTIFACTS } from './validate-data.mjs';

const APP = { kind: 'node', start: 'npm run start' };

/** Returns a changed file with one added line, unless `overrides` says otherwise. */
function file(path, overrides = {}) {
	return { path, status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+x', ...overrides };
}

/** Returns the names of the artifacts that apply. */
function applying(files, context = {}) {
	const verdicts = settle(assess(files, { app: APP, ...context }));

	return Object.keys(verdicts).filter((name) => verdicts[name].applies);
}

describe('kindOf', () => {
	for (const [path, kind] of [
		['package-lock.json', 'lockfile'],
		['services/api/go.sum', 'lockfile'],
		['dist/app.js', 'generated'],
		['src/api.generated.ts', 'generated'],
		['src/Button.test.tsx', 'test'],
		['tests/test_app.py', 'test'],
		['src/__fixtures__/api.ts', 'test'],
		['src/IgLoaderTests.cs', 'test'],
		['app/src/CartTest.kt', 'test'],
		['App.Tests/Helpers/Fake.cs', 'test'],
		['src/Latest.java', 'source'],
		['src/TestRunner.cs', 'source'],
		['docs/index.md', 'docs'],
		['.github/workflows/ci.yaml', 'tooling'],
		['.claude/scripts/check.mjs', 'tooling'],
		['src/Button.tsx', 'ui'],
		['public/logo.svg', 'asset'],
		['Dockerfile', 'infrastructure'],
		['package.json', 'manifest'],
		['requirements.txt', 'manifest'],
		['api/requirements-dev.txt', 'manifest'],
		['requirements/base.txt', 'manifest'],
		['CMakeLists.txt', 'manifest'],
		['notes/todo.txt', 'docs'],
		['docs/requirements.md', 'docs'],
		['src/main.rs', 'source'],
		['tsconfig.json', 'config'],
		['Makefile', 'other'],
		['scripts/release', 'source'],
		['bin/tool', 'source'],
		['build/setup.ps1', 'source'],
	]) {
		it(`reads ${path} as ${kind}`, () => assert.equal(kindOf(path), kind));
	}
});

describe('settle', () => {
	const offered = assess([file('a.ts')], { app: null });

	it('offers a contract only when the change names something that others use', () => {
		assert.equal(settle(offered, { publicChanges: ['load'] }).contract.applies, true);
		assert.equal(settle(offered, null).contract.applies, false);
		assert.deepEqual(settle(offered, { publicChanges: [] }).contract, {
			applies: false,
			reason: 'nothing that others call, set or read changes',
		});
		assert.equal(
			settle(assess([file('docs/a.md')], { app: null }), { publicChanges: ['x'] }).contract.applies,
			false,
		);
	});

	it('offers calls and a fix only when the change names them', () => {
		const named = { calls: ['Rates'], fixes: 'It failed.' };
		const applies = (change) => ['network', 'bug-fix'].filter((name) => settle(offered, change)[name].applies);

		assert.deepEqual(applies(named), ['network', 'bug-fix']);
		assert.deepEqual(applies({ ...named, calls: [] }), ['bug-fix']);
		assert.deepEqual(applies({}), []);
		assert.equal(settle(offered, {})['bug-fix'].reason, 'the change repairs no fault');
	});

	it('offers the network calls when a measurement found others, unless the user ruled them out', () => {
		const ruledOut = assess([file('a.ts')], { app: null, choice: { asked: [], ruledOut: ['network'] } });

		assert.equal(settle(offered, { calls: [] }, ['loading: script /a.js']).network.applies, true);
		assert.equal(settle(offered, { calls: [] }, []).network.applies, false);
		assert.equal(settle(ruledOut, {}, ['loading: script /a.js']).network.applies, false);
	});

	it('keeps a contract that the user asked for', () => {
		const asked = assess([file('a.ts')], { app: null, choice: { asked: ['contract'], ruledOut: [] } });

		assert.equal(settle(asked, { publicChanges: [] }).contract.applies, true);
	});
});

describe('describeRebuild', () => {
	const manifest = (patch) => [{ ...file('package.json'), patch }];

	it('sees another build, other packages, and many code files', () => {
		const many = Array.from({ length: 15 }, (_, index) => file(`src/${index}.ts`));

		assert.match(
			describeRebuild([{ ...file('vite.config.ts'), status: 'added' }]),
			/built changes in vite\.config\.ts/,
		);
		assert.match(describeRebuild(manifest('@@ -1 +1 @@\n-\t"jquery": "3"\n+\t"react": "19"')), /other packages/);
		assert.match(describeRebuild(many), /^15 code files change$/);
	});

	it('leaves a new version, a changed setting and a few files alone', () => {
		assert.equal(describeRebuild(manifest('@@ -1 +1 @@\n-\t"react": "18"\n+\t"react": "19"')), null);
		assert.equal(describeRebuild([{ ...file('vite.config.ts'), status: 'modified' }, file('src/a.ts')]), null);
	});
});

describe('assess', () => {
	it('shows no screen of a mobile app that nothing opens in a browser', () => {
		const shown = (app) => assess([file('src/Button.tsx')], { app, isMobile: true })['visual-diff'];

		assert.equal(shown(APP).applies, true);

		for (const app of [null, { ...APP, start: null }]) {
			assert.equal(shown(app).applies, false);
			assert.match(shown(app).reason, /is a mobile app, and nothing was found that opens it in a browser/);
		}
	});

	it('offers nothing for documentation, tests and the settings of a tool', () => {
		const paths = [
			'.eslintrc.js',
			'web/.gitignore',
			'.claude/skills/x/SKILL.md',
			'.claude/skills/x/scripts/a.test.mjs',
			'docs/a.md',
		];

		assert.deepEqual(applying(paths.map((path) => file(path))), []);
	});

	it('offers a comparison and a tour, and nothing that runs, for a change to settings', () => {
		for (const path of ['.github/workflows/ci.yaml', 'config/limits.toml', 'Makefile']) {
			assert.deepEqual(applying([file(path)]), ['code-tour', 'architecture'], path);
		}
	});

	it('reads code in a folder that starts with a dot as code', () => {
		for (const path of ['.claude/skills/x/scripts/a.mjs', '.github/actions/x/index.js', 'tools/.bin/run']) {
			assert.deepEqual(applying([file(path)]), ['code-tour', 'architecture', 'demo'], path);
		}
	});

	it('expects a demo of something new, and says so', () => {
		const files = [file('.claude/skills/x/a.mjs', { status: 'added' }), file('.claude/scripts/check.mjs')];

		assert.match(
			assess(files, { app: APP }).demo.reason,
			/^adds 1 code files, so it may bring something new to use/,
		);
		assert.equal(assess(files.slice(1), { app: APP }).demo.reason, '1 code files changed');
	});

	it('takes a licence or a changelog for documentation, but not code named after one', () => {
		assert.deepEqual(
			['LICENSE', 'LICENSE-MIT', 'CHANGELOG.md', 'src/Changelog.tsx', 'src/license.ts'].map(kindOf),
			['docs', 'docs', 'docs', 'ui', 'source'],
		);
	});

	it('offers a code tour of documentation alone above 5 files, not at 5', () => {
		const files = Array.from({ length: 6 }, (_, index) => file(`docs/${index}.md`));

		assert.deepEqual(applying(files), ['code-tour']);
		assert.deepEqual(applying(files.slice(1)), []);
	});

	it('leaves lockfile lines out of the code tour limit', () => {
		assert.deepEqual(
			applying([file('docs/a.md', { additions: 200 }), file('uv.lock', { additions: 9000 })], { app: null }),
			[],
		);
		assert.deepEqual(applying([file('docs/a.md', { additions: 201 })]), ['code-tour']);
	});

	it('offers everything for an interface change', () => {
		assert.deepEqual(applying([file('src/Button.tsx')]), [
			'code-tour',
			'architecture',
			'visual-diff',
			'performance',
			'demo',
		]);
	});

	it('names the files that make performance worth a look', () => {
		const files = ['package.json', 'a.ts', 'b.ts', 'c.ts'].map((path) => file(path));

		assert.match(
			assess(files, { app: APP }).performance.reason,
			/^4 files .* changed: package\.json, a\.ts, b\.ts and 1 more$/,
		);
	});

	it('offers a visual diff for a dependency update, which can change how a page looks', () => {
		assert.deepEqual(applying([file('package.json'), file('package-lock.json')]), [
			'code-tour',
			'architecture',
			'visual-diff',
			'performance',
		]);
		assert.deepEqual(applying([file('package-lock.json')]), ['performance']);
	});

	it('offers no visual diff for a dependency update of a package that serves no page', () => {
		assert.deepEqual(applying([file('package.json')], { app: { kind: 'node', start: null } }), [
			'code-tour',
			'architecture',
			'performance',
		]);
	});

	it('offers commands to measure and show, but no picture, when there is no page', () => {
		assert.deepEqual(applying([file('src/lib.rs')], { app: null }), [
			'code-tour',
			'architecture',
			'performance',
			'demo',
		]);
		assert.deepEqual(applying([file('Cargo.toml')], { app: null }), ['code-tour', 'architecture']);
	});

	it('offers a comparison and a tour for two changed lines, whatever they say', () => {
		const patch = '@@ -4 +4 @@\n-	if (depth > 0) {\n+	if (depth > 1) {';
		const { architecture, 'code-tour': tour } = assess([file('src/reader.go', { patch, deletions: 1 })], {
			app: null,
		});

		assert.deepEqual([architecture.applies, tour.applies], [true, true]);
	});

	it('offers a comparison when one file changes how the others are read, beside its tests and documentation', () => {
		const files = [
			file('packages/go/reader/archive.go', { additions: 61, deletions: 9 }),
			file('packages/go/reader/metadata.go', { status: 'added', additions: 88 }),
			file('packages/go/reader/archive_test.go', { additions: 140 }),
			file('docs/usage/guides.md'),
		];

		assert.equal(assess(files, { app: null }).architecture.applies, true);
	});

	it('names the files behind a comparison and a tour, and gives no count to read as a verdict', () => {
		const files = ['a.ts', 'b.ts', 'c.ts', 'd.ts'].map((path) => file(`src/${path}`));
		const { architecture, 'code-tour': tour } = assess([file('docs/a.md'), ...files], { app: null });

		for (const { reason } of [architecture, tour]) {
			assert.match(reason, /^code or settings change in src\/a\.ts, src\/b\.ts, src\/c\.ts and 1 more; the diff/);
			assert.doesNotMatch(reason, /limit|\d+ files|\d+ lines/);
		}

		assert.equal(assess([file('docs/a.md')], { app: null }).architecture.reason, 'no code or settings change');
	});

	for (const name of ARTIFACTS) {
		it(`offers ${name} when the user asked for it, and never when they ruled it out`, () => {
			const files = [file('src/Button.tsx', { additions: 300 }), file('Dockerfile')];
			const asked = assess([file('docs/a.md')], { app: null, choice: { asked: [name], ruledOut: [] } });
			const ruledOut = assess(files, { app: APP, choice: { asked: [], ruledOut: [name] } });

			assert.deepEqual([asked[name].applies, asked[name].asked], [true, true]);
			assert.match(asked[name].reason, /^the user asked for it; /);
			assert.equal(assess(files, { app: APP })[name].applies, true);
			assert.deepEqual(ruledOut[name], { applies: false, reason: 'the user ruled it out', ruledOut: true });
			assert.equal(Object.values(ruledOut).filter(({ applies }) => applies).length, ARTIFACTS.length - 1);
		});
	}
});

describe('opensPage', () => {
	for (const [name, form, expected] of [
		['visual-diff', { states: [{}] }, true],
		['performance', { timing: [{}] }, false],
		['performance', { timing: [{}], page: { path: '/' } }, true],
		['performance', { note: 'The first page is measured.' }, true],
		['network', { cases: [{ command: 'node run.mjs' }] }, false],
		['bug-fix', { cases: [{ command: 'node run.mjs' }, { page: { path: '/' } }] }, true],
		['demo', { scenes: [{ kind: 'terminal' }] }, false],
		['demo', { scenes: [{ kind: 'terminal' }, { kind: 'ui' }] }, true],
		['performance', { skip: 'nothing to measure' }, false],
		['visual-diff', undefined, false],
		['code-tour', { stops: [{}] }, false],
	]) {
		it(`is ${expected} for ${name} with ${JSON.stringify(form)}`, () => {
			assert.equal(opensPage(name, form), expected);
		});
	}
});

describe('runsCode', () => {
	it('says yes for the architecture only when it shows data, and no for what is skipped', () => {
		assert.equal(runsCode('architecture', { data: { recorded: { command: 'x' } } }), true);
		assert.equal(runsCode('architecture', { data: { skip: 'x' } }), false);
		assert.deepEqual(
			[runsCode('demo', {}), runsCode('demo', { skip: 'x' }), runsCode('demo')],
			[true, false, false],
		);
		assert.equal(runsCode('code-tour', {}), false);
	});
});
