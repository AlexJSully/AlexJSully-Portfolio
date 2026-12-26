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
	const verdicts = assess(files, { app: APP, ...context });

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

describe('assess', () => {
	it('offers nothing for configuration, documentation and tests', () => {
		const paths = [
			'.github/workflows/ci.yaml',
			'.eslintrc.js',
			'.claude/skills/x/SKILL.md',
			'.claude/skills/x/scripts/a.test.mjs',
			'docs/a.md',
		];

		assert.deepEqual(applying(paths.map((path) => file(path))), []);
	});

	it('offers a demo alone for code in a folder that starts with a dot', () => {
		for (const path of ['.claude/skills/x/scripts/a.mjs', '.github/actions/x/index.js', 'tools/.bin/run']) {
			assert.deepEqual(applying([file(path)]), ['demo'], path);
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

	it('names the files that make performance worth a look', () => {
		const files = ['package.json', 'a.ts', 'b.ts', 'c.ts'].map((path) => file(path));

		assert.match(
			assess(files, { app: APP }).performance.reason,
			/^4 files .* changed: package\.json, a\.ts, b\.ts and 1 more$/,
		);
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

	it('offers an architecture comparison when what data holds or where it goes can change', () => {
		const offers = (path, line = '+x') => applying([file(path, { patch: line })]).includes('architecture');

		for (const path of [
			'db/migrations/004_add.rb',
			'api/order.proto',
			'prisma/schema.prisma',
			'src/user.model.ts',
		]) {
			assert.ok(offers(path), path);
		}

		for (const line of [
			"+await fetch('/api/orders')",
			'-cursor.execute("SELECT id FROM orders")',
			'+query = "UPDATE orders SET paid = 1"',
			'+channel.publish(message)',
			"+localStorage.setItem('seen', 1)",
			'-const order = JSON.parse(text)',
			'+order = json.loads(text)',
			'+if err := json.Unmarshal(body, &order); err != nil {',
			'+Order order = JsonSerializer.Deserialize<Order>(text);',
		]) {
			assert.ok(offers('src/orders.py', line), line);
			assert.ok(!offers('tests/orders_test.py', line), line);
		}

		for (const line of [
			'+total = price * count',
			"+import { Select } from './select'",
			'+<Select label="Sent">from</Select>',
			'+// Update the label and set the title',
		]) {
			assert.ok(!offers('src/orders.ts', line), line);
		}

		assert.ok(!offers('src/orders.py', " await fetch('/api/orders')"));
	});

	for (const name of ['code-tour', 'architecture', 'visual-diff', 'performance', 'demo']) {
		it(`offers ${name} when the user asked for it, and never when they ruled it out`, () => {
			const files = [file('src/Button.tsx', { additions: 300 }), file('Dockerfile')];
			const asked = assess([file('docs/a.md')], { app: null, choice: { asked: [name], ruledOut: [] } });
			const ruledOut = assess(files, { app: APP, choice: { asked: [], ruledOut: [name] } });

			assert.deepEqual([asked[name].applies, asked[name].asked], [true, true]);
			assert.match(asked[name].reason, /^the user asked for it; /);
			assert.equal(assess(files, { app: APP })[name].applies, true);
			assert.deepEqual(ruledOut[name], { applies: false, reason: 'the user ruled it out', ruledOut: true });
			assert.equal(Object.values(ruledOut).filter(({ applies }) => applies).length, 4);
		});
	}
});
