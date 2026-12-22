import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assess, kindOf } from './applicability.mjs';

const APP = { kind: 'node', start: 'npm run start' };

/** Returns a changed file with one added line, unless `overrides` says otherwise. */
function file(path, overrides = {}) {
	return { path, status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n+x', ...overrides };
}

/** Returns the names of the artifacts that apply. */
function applying(files, context = {}) {
	const verdicts = assess(files, { app: APP, demoRequested: false, ...context });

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
		['docs/index.md', 'docs'],
		['.github/workflows/ci.yaml', 'tooling'],
		['.claude/scripts/check.mjs', 'tooling'],
		['src/Button.tsx', 'ui'],
		['public/logo.svg', 'asset'],
		['Dockerfile', 'infrastructure'],
		['package.json', 'manifest'],
		['src/main.rs', 'source'],
		['tsconfig.json', 'config'],
		['Makefile', 'other'],
	]) {
		it(`reads ${path} as ${kind}`, () => assert.equal(kindOf(path), kind));
	}
});

describe('assess', () => {
	it('offers nothing for tooling, documentation and tests', () => {
		assert.deepEqual(applying([file('.claude/a.mjs'), file('docs/a.md'), file('src/a.test.ts')]), []);
	});

	it('takes a licence or a changelog for documentation, but not code named after one', () => {
		assert.deepEqual(
			['LICENSE', 'LICENSE-MIT', 'CHANGELOG.md', 'src/Changelog.tsx', 'src/license.ts'].map(kindOf),
			['docs', 'docs', 'docs', 'ui', 'source'],
		);
	});

	it('offers a code tour above 5 reviewable files, not at 5', () => {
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

	it('offers a visual diff, performance and a demo for an interface change', () => {
		assert.deepEqual(applying([file('src/Button.tsx')]), ['visual-diff', 'performance', 'demo']);
	});

	it('offers a visual diff for a dependency update, which can change how a page looks', () => {
		assert.deepEqual(applying([file('package.json'), file('package-lock.json')]), ['visual-diff', 'performance']);
	});

	it('offers no visual diff for a dependency update of a package that serves no page', () => {
		assert.deepEqual(applying([file('package.json')], { app: { kind: 'node', start: null } }), ['performance']);
	});

	it('offers commands to measure and show, but no picture, when there is no page', () => {
		assert.deepEqual(applying([file('src/lib.rs')], { app: null }), ['performance', 'demo']);
		assert.deepEqual(applying([file('Cargo.toml')], { app: null }), []);
	});

	it('offers an architecture comparison when modules appear or connect differently', () => {
		const added = [file('a.go', { status: 'added' }), file('b.go', { status: 'added' })];
		const rewired = ['a.ts', 'b.ts', 'c.ts'].map((path) => file(path, { patch: "+import { x } from '../x';" }));

		assert.ok(applying(added).includes('architecture'));
		assert.ok(applying(rewired).includes('architecture'));
		assert.ok(!applying(rewired.slice(1)).includes('architecture'));
	});

	it('offers a demo when one is asked for, whatever changed', () => {
		assert.deepEqual(applying([file('docs/a.md')], { demoRequested: true }), ['demo']);
	});
});
