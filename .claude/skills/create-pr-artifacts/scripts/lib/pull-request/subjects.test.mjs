import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Checker } from './forms/checker.mjs';
import { SUBJECTS, adviceFor, checkSubjects, questionsAbout, suggestSubjects } from './subjects.mjs';

const file = (path, lines = 10, patch = '') => ({ path, additions: lines, deletions: 0, patch });

describe('suggestSubjects', () => {
	for (const [subject, ...files] of [
		['game', file('src/physics/step.ts'), file('src/physics/step.test.ts', 900)],
		['game', file('src/loop.ts', 10, '@@ -1 +1 @@\n+const x = speed * deltaTime;')],
		['game', file('src/engine/step.ts', 10, '@@ -1 +1 @@\n+function advance(state: GameState) {}')],
		['data', file('internal/loader/archive.go')],
		['data', file('db/migrations/0002_mail.sql')],
		['interface', file('src/Menu.tsx'), file('src/menu.css')],
		['service', file('server/orders.py')],
		['tool', file('cmd/run.go')],
		['build', file('package.json', 2), file('package-lock.json', 5000)],
		['ai', file('src/summary.py', 10, '@@ -1 +1 @@\n+client = anthropic.Anthropic()')],
		['other', file('src/colour.ts')],
	]) {
		it(`finds ${subject} in ${files[0].path}`, () => assert.equal(suggestSubjects(files)[0], subject));
	}

	it('says nothing from an unchanged line, a test, a document or an agent folder', () => {
		const files = [
			file('src/a.ts', 5, '@@ -1 +1 @@\n const x = deltaTime;\n+const y = 1;'),
			file('test/physics/step.ts', 500),
			file('docs/api/routes.md', 500),
			file('.agent/scripts/run.mjs', 500),
		];

		assert.deepEqual(suggestSubjects(files), ['other']);
	});

	it('names at most two, and leaves out a subject of a few lines', () => {
		assert.deepEqual(suggestSubjects([file('src/Menu.tsx', 100), file('server/a.ts', 5)]), ['interface']);
		assert.deepEqual(suggestSubjects([file('src/Menu.tsx', 100), file('server/a.ts', 90)]), [
			'interface',
			'service',
		]);
	});
});

describe('checkSubjects', () => {
	it('takes one or two known names', () => {
		const problemsOf = (about) => {
			const check = new Checker();

			checkSubjects(check, about, 'about');

			return check.problems;
		};

		assert.deepEqual(problemsOf(['game', 'data']), []);
		assert.deepEqual(problemsOf([]), ['about: has 0 items, and 1 to 2 are allowed']);
		assert.deepEqual(problemsOf(['shop']), [`about[0]: must be one of ${SUBJECTS.join(', ')}`]);
		assert.deepEqual(problemsOf(undefined), ['about: must be a list']);
	});
});

describe('adviceFor', () => {
	it('says what is worth measuring and showing for the chosen subjects only', () => {
		const text = adviceFor(['game'], ['performance', 'demo']).join('\n');

		assert.match(text, /- game, performance: `page` with `"figures":\["frames"\]`/);
		assert.match(text, /- game, demo: play the changed part/);
		assert.ok(!/tokens|outputFiles/.test(text));
	});

	it('leaves out an artifact that does not apply, and says nothing about any other change', () => {
		assert.ok(!adviceFor(['data'], ['demo']).join('\n').includes('performance'));
		assert.deepEqual(adviceFor(['other'], ['performance', 'demo']), []);
	});
});

describe('questionsAbout', () => {
	const asked = (about, forms) => questionsAbout({ change: { about }, ...forms });

	it('asks why a game was measured without frames', () => {
		assert.match(asked(['game'], { performance: { page: { path: '/' } } })[0], /no frame rate was measured/);
		assert.deepEqual(asked(['game'], { performance: { page: { figures: ['frames'] } } }), []);
		assert.deepEqual(
			asked(['game'], { performance: { files: [{ text: 'print("measure Frame rate: 58 fps")' }] } }),
			[],
		);
	});

	it('asks why a change of data has no data diagram', () => {
		assert.match(asked(['data'], { architecture: { data: { skip: 'Same rows.' } } })[0], /has no data diagram/);
		assert.deepEqual(asked(['data'], { architecture: { data: { summary: 'x' } } }), []);
	});

	it('asks nothing about another subject, or about an artifact that is skipped with a reason', () => {
		assert.deepEqual(asked(['tool'], { performance: { page: {} }, architecture: { data: { skip: 'x' } } }), []);
		assert.deepEqual(asked(['game', 'data'], { performance: { skip: 'x' }, architecture: { skip: 'x' } }), []);
	});
});
