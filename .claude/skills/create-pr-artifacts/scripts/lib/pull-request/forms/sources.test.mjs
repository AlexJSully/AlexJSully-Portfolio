import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Checker } from './checker.mjs';
import { kindOfSource, sources } from './sources.mjs';

/** Returns the problems of one source. */
function problemsOf(source, id = 'it') {
	const check = new Checker();

	sources.check(check, { [id]: source }, 'sources');

	return check.problems;
}

describe('the sources', () => {
	it('takes one of each kind', () => {
		for (const source of [
			{ file: 'a.ts', quote: 'return 1;' },
			{ says: 'It is slow.', from: 'title' },
			{ absent: 'loadAll' },
			{ link: 'https://example.com', name: 'The guide' },
			{ docs: 'https://git-scm.com/docs/git#_options', quote: 'the stupid content tracker' },
		]) {
			assert.deepEqual(problemsOf(source), []);
			assert.equal(
				kindOfSource(source),
				['docs', 'quote', 'says', 'absent', 'link'].find((key) => key in source),
			);
		}
	});

	for (const [what, source, expected] of [
		['a quote that is too short to mean one place', { file: 'a.ts', quote: 'x' }, /quote: needs 5 characters/],
		['another side', { file: 'a.ts', side: 'after', quote: 'return 1;' }, /side: must be base/],
		[
			'words of nobody',
			{ says: 'It is slow.', from: 'me' },
			/from: must be one of description, title, issue, commits/,
		],
		['words of a person that are in every text', { says: 'e', from: 'description' }, /says: needs 5 characters/],
		['a field of another kind', { absent: 'x', name: 'x' }, /name: is not a known field/],
		[
			'an address that is not encrypted',
			{ link: 'http://example.com', name: 'x' },
			/link: must be a whole address/,
		],
		[
			'a program in place of an address',
			{ link: 'javascript:alert(1)', name: 'x' },
			/link: must be a whole address/,
		],
		[
			'documentation with something for its site to read',
			{ docs: 'https://git-scm.com/search?q=octo', quote: 'the stupid content tracker' },
			/docs: must be a whole address that starts with https:\/\/ and has no question mark/,
		],
		[
			'documentation on this computer',
			{ docs: 'https://localhost/git', quote: 'the stupid content tracker' },
			/docs: must be a whole address/,
		],
		[
			'words of documentation that say nothing by themselves',
			{ docs: 'https://git-scm.com/docs', quote: 'content tracker' },
			/quote: needs 20 characters or more, so that it says something by itself/,
		],
		['nothing', null, /must have one of/],
	]) {
		it(`refuses ${what}`, () => {
			const problems = problemsOf(source);

			assert.equal(problems.length, 1, problems.join('\n'));
			assert.match(problems[0], expected);
		});
	}

	it('refuses a name that a mark cannot hold or that a page uses itself', () => {
		for (const id of ['2nd', 'two words', 'run', 'gh-12', 'skill-commit']) {
			assert.match(problemsOf({ absent: 'x' }, id).join(), /needs another name/);
		}
	});
});
