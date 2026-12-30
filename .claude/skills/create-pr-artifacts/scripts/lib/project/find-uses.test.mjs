import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findUses } from './find-uses.mjs';

describe('findUses', () => {
	it('finds commands, pages, examples and guides anywhere in the repository', () => {
		const uses = findUses(
			[
				'Makefile',
				'README.md',
				'cmd/validate/main.go',
				'cmd/validate/flags.go',
				'crates/cli/src/bin/lint.rs',
				'tools/report/__main__.py',
				'packages/web/bin/serve.js',
				'examples/clinic/guide.json',
				'examples/clinic/notes/a.json',
				'web/validator/index.html',
				'app/orders/page.tsx',
				'src/reader.go',
				'packages/web/README.md',
			],
			['src/reader.go'],
		);

		assert.deepEqual(uses, [
			'Commands: cmd/validate, crates/cli/src/bin/lint.rs, tools/report, packages/web/bin/serve.js',
			'Pages: web/validator/index.html, app/orders/page.tsx',
			'Examples: examples/clinic',
			'Tasks: Makefile',
			'Guides: README.md, packages/web/README.md',
		]);
	});

	it('finds skills that an agent runs, and the script that each one starts with', () => {
		assert.deepEqual(
			findUses(
				[
					'skills/make-pages/SKILL.md',
					'skills/make-pages/scripts/make-pages.mjs',
					'skills/make-pages/scripts/make-pages.test.mjs',
					'skills/make-pages/scripts/lib/read.mjs',
					'skills/say-hello/SKILL.md',
				],
				['skills/make-pages/scripts/lib/read.mjs'],
			),
			[
				'Commands: skills/make-pages/scripts/make-pages.mjs',
				'Skills: skills/make-pages/SKILL.md, skills/say-hello/SKILL.md',
			],
		);
	});

	it('leaves out tests, built files and installed packages', () => {
		assert.deepEqual(
			findUses(
				[
					'tests/fixtures/site/index.html',
					'dist/index.html',
					'node_modules/x/README.md',
					'vendor/x/cmd/y/main.go',
					'cmd/validate/main_test.go',
				],
				[],
			),
			[],
		);
	});

	it('names first what is nearest to the change, and says how many it leaves out', () => {
		const paths = Array.from({ length: 12 }, (_, index) => `packages/p${index}/README.md`);
		const [guides] = findUses(paths, ['packages/p9/src/a.go']);

		assert.match(guides, /^Guides: packages\/p9\/README\.md, packages\/p0\/README\.md, .* and 4 more$/);
	});
});
