import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { findSceneMeans } from './find-scene-means.mjs';

const folders = [];

afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** Finds the means of a synthetic project, which has the given text in each file. */
function meansOf(files, changed = []) {
	const root = mkdtempSync(join(tmpdir(), 'scene-means-'));

	folders.push(root);

	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}

	return findSceneMeans(root, changed);
}

describe('findSceneMeans', () => {
	it('names the hooks of a page with the flag that turns them on, and leaves out the ones of a script', () => {
		assert.deepEqual(
			meansOf({
				'src/main.ts':
					"if (env.DEV || env.E2E === '1') {\n\twindow.__STORE = store;\n\twindow.__VIEW = view;\n}\n",
				'scripts/time.mjs': 'window.__frames = [];\n',
				'src/other.ts': 'if (window.__STORE === null) stop();\n',
			}),
			["Test hooks: window.__STORE, window.__VIEW in src/main.ts, only when `env.DEV || env.E2E === '1'`"],
		);
	});

	it('names the helpers of tests that set a scene, the ones that hold it still first', () => {
		assert.deepEqual(
			meansOf({
				'tests/e2e/utils.ts':
					'export async function startRun() {}\nexport const START_AT = 1;\nexport async function holdCity() {}\nexport function sum() {}\n',
				'tests/e2e/city.spec.ts': 'export function holdNothing() {}\n',
				'tests/support/pages.py': 'def login(page):\n\tpass\n\ndef seed_orders():\n\tpass\n',
			}),
			[
				'Test helpers in tests/e2e/utils.ts: holdCity, startRun',
				'Test helpers in tests/support/pages.py: seed_orders, login',
			],
		);
	});

	it('names changed tests of a page, scene scripts, synthetic data and stories, the changed ones first', () => {
		const files = Object.fromEntries(
			[
				'e2e/touch.spec.ts',
				'src/sum.test.ts',
				'scripts/docs-screenshots.mjs',
				'scripts/expressions.mjs',
				'db/seeds.rb',
				'spec/fixtures/orders.yml',
				'src/A.stories.tsx',
				'src/B.stories.tsx',
				'node_modules/x/fixtures/a.json',
			].map((path) => [path, '']),
		);

		assert.deepEqual(
			meansOf(files, ['src/sum.test.ts', 'e2e/touch.spec.ts', 'src/B.stories.tsx', 'e2e/gone.spec.ts']),
			[
				'Tests of a page that the pull request changes: e2e/touch.spec.ts',
				'Scripts that set scenes: scripts/docs-screenshots.mjs',
				'Synthetic data: db/seeds.rb, spec/fixtures',
				'Stories: src/B.stories.tsx, src/A.stories.tsx',
			],
		);
	});

	it('names the parameters of an address and the keys of saved data, each once', () => {
		assert.deepEqual(
			meansOf({
				'src/a.js':
					"new URLSearchParams(location.search).get('map');\nlocalStorage.getItem('seen');\nlocalStorage.setItem('seen', '1');\n",
				'shop/views.py': "page = request.GET.get('page')\n",
			}).toSorted(),
			['Saved data: seen', 'URL parameters: page, map'].toSorted(),
		);
	});

	it('says how many it leaves out', () => {
		const stories = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`src/${index}.stories.tsx`, '']));

		assert.match(meansOf(stories)[0], /^Stories: src\/0\.stories\.tsx, .* and 3 more$/);
	});

	it('finds nothing in a project that has none, or in a folder that is not there', () => {
		assert.deepEqual(meansOf({ 'main.go': 'package main\n', 'README.md': '# x\n' }), []);
		assert.deepEqual(findSceneMeans(join(tmpdir(), 'no-such-folder'), []), []);
	});
});
