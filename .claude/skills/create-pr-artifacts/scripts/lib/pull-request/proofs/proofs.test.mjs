import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitsOf } from '../../../test-support/commits.mjs';
import { ARCHITECTURE, GOOD, METHOD, PLACES, PROVED_BY, SERVICE, problemsOf } from '../../../test-support/forms.mjs';
import { checkData } from '../validate-data.mjs';
import { prove as proveAll } from './proofs.mjs';

/** Returns the problems of an architecture whose summary is another text. */
const problemsWith = (summary, sources = {}) =>
	problemsOf({ architecture: { ...ARCHITECTURE, summary }, sources: { ...PROVED_BY, ...sources } });

/** Returns the problems of one source that a summary names. */
const problemsOfSource = (source) => problemsWith('It moves.[^it]', { it: source });

/** Returns the proofs of the complete data with some of its forms replaced. */
const prove = async (changes = {}, places = {}) =>
	(await checkData({ ...GOOD, ...changes }, { ...PLACES, ...places })).proofs;

describe('what stands beside a statement', () => {
	it('comes with all of it when it is too long to show', async () => {
		const evidenceOf = async (last) => {
			const form = { rows: [...Array.from({ length: 70 }, (_, index) => `row ${index}`), last] };
			const check = {
				problems: [],
				labels: [],
				statements: [{ path: 'demo.chosen', text: 'It opens.', beside: [{ form }] }],
			};
			const { entries } = await proveAll(check, { demo: { chosen: 'It opens.' } }, { ...PLACES, files: [] });

			return entries[0].evidence[0];
		};
		const [one, other] = [await evidenceOf('It opens.'), await evidenceOf('It shuts.')];

		assert.equal(one.text, other.text);
		assert.match(one.text, /\(\d+ more lines\)$/);
		assert.match(one.whole, /"It opens\."/);
		assert.match(other.whole, /"It shuts\."/);
	});
});

describe('a statement', () => {
	it('is refused without a source, also when only its last sentence has none', async () => {
		for (const text of ['It moves.', 'It moves.[^menu] It is fast.']) {
			assert.deepEqual(await problemsWith(text), [
				'architecture.summary: ends without a source. Name one in `sources`, and put its mark, such as [^retry], after the sentence that it proves',
			]);
		}
	});

	it('is refused with a source that the data does not describe, or a run where nothing runs', async () => {
		assert.deepEqual(await problemsWith('It moves.[^guess]'), [
			'architecture.summary: names [^guess], which `sources` does not have',
		]);

		const tour = { ...GOOD['code-tour'], summary: 'It moves.[^run]' };

		assert.deepEqual(await problemsOf({ 'code-tour': tour }), [
			'code-tour.summary: names [^run], but code-tour runs nothing; quote the code in place of it',
		]);
	});

	it('is refused when it names code that its source does not hold', async () => {
		assert.deepEqual(await problemsWith('It calls `two` in `main`.[^menu]'), []);
		assert.deepEqual(await problemsWith('It calls `openMenu()` in `a.ts`.[^menu]'), [
			'architecture.summary: names openMenu(), which its sources do not hold; quote the code that does, or say it in words',
		]);
	});

	it('may name what the setup of a page holds at the start of a line', async () => {
		const page = {
			path: '/',
			input: 'One menu.',
			synthetic: null,
			covers: ['menu'],
			leavesOut: '`openMenu` runs before.',
		};
		const performance = { ...GOOD.performance, page };
		const setup = (set) =>
			problemsOf({ scene: { about: 'One menu.', synthetic: true, set, ready: 'window.menu' }, performance });

		assert.deepEqual(await setup('const menu = 1;\nopenMenu(menu);'), []);
		assert.match((await setup('const menu = 1;')).join(), /leavesOut: names openMenu, which/);
	});

	it('is refused beside lines that do not hold a name of several words, a flag or a path', async () => {
		const [stop] = GOOD['code-tour'].stops;
		const noted = (note) => problemsOf({ 'code-tour': { ...GOOD['code-tour'], stops: [{ ...stop, note }] } });

		assert.deepEqual(await noted('`main` returns `two(menu)`.'), []);

		for (const name of ['menu.openAll', '--dry-run', 'src/none.ts']) {
			assert.deepEqual(await noted(`It reads \`${name}\`.`), [
				`code-tour.stops[0].note: names ${name}, which its sources do not hold; quote the code that does, or say it in words`,
			]);
		}
	});

	it('is refused with an issue that the author names in another repository', async () => {
		const stated = async (body, changes = {}) => {
			const pull = { ...PLACES.pull, body, issues: [], ...changes };
			const architecture = { ...ARCHITECTURE, summary: 'It closes #5.[^menu]' };
			const sources = { menu: PROVED_BY.menu };

			return (await checkData({ ...GOOD, architecture, sources, 'bug-fix': { skip: 'x' } }, { ...PLACES, pull }))
				.problems;
		};

		for (const body of ['Closes #5.', 'See octo/app#5.', 'See https://github.com/octo/app/issues/5.']) {
			assert.deepEqual(await stated(body), [], body);
		}

		const issue = { ...PLACES.pull.issues[0], name: 'Octo/App#5' };

		assert.deepEqual(await stated('', { issues: [issue] }), [], 'GitHub reads both spellings of a name as one');

		for (const body of ['See other/lib#5.', 'See https://github.com/other/lib/pull/5.', 'It is &#5; here.']) {
			assert.match((await stated(body)).join(), /architecture\.summary: names #5, which neither/, body);
		}
	});

	it('is refused with an address, or with an issue that nobody else names', async () => {
		assert.deepEqual(await problemsWith('See https://example.com for more.[^menu]'), [
			'architecture.summary: holds an address; describe it in `sources` as a `link`, and put its mark here',
		]);
		assert.deepEqual(await problemsWith('It closes #12, and not #99.[^menu]'), [
			'architecture.summary: names #99, which neither the pull request nor its commits and issues name',
		]);
	});

	it('needs more than an address as its proof', async () => {
		const docs = { link: 'https://docs.example.com/menu', name: 'The guide' };
		const commits = commitsOf(
			{ 'base:a.ts': `x ${docs.link}`, 'head:a.ts': 'return two(menu);' },
			{ isComplete: true },
		);
		const data = (summary) => ({
			...GOOD,
			...Object.fromEntries(Object.keys(GOOD).map((name) => [name, undefined])),
			madeWith: GOOD.madeWith,
			change: GOOD.change,
			sources: { docs, menu: PROVED_BY.menu },
			contract: undefined,
			network: { ...GOOD.network, summary },
		});
		const places = { ...PLACES, applies: [], commits };

		assert.deepEqual((await checkData(data('It opens.[^menu] [^docs]'), places)).problems, []);
		assert.deepEqual((await checkData(data('It opens.[^docs]'), places)).problems, [
			'network.summary: is proved by nothing but an address; name the code or the words that say it as well',
		]);
	});
});

describe('an amount', () => {
	const code = 'const WAIT = 5000;\nconst LIMIT = 20;\n';
	const places = {
		...PLACES,
		pull: { ...PLACES.pull, files: [{ path: 'a.ts', status: 'modified', patch: `@@ -1 +1,2 @@\n+${code}` }] },
		commits: commitsOf({ 'head:a.ts': code }),
		applies: [],
	};
	const problemsOfNote = async (summary) => {
		const { network, ...others } = GOOD;
		const data = {
			madeWith: others.madeWith,
			change: { ...others.change, behaviours: [{ ...others.change.behaviours[0], files: ['a.ts'] }] },
			sources: { wait: { file: 'a.ts', quote: 'WAIT = 5000' }, limit: { file: 'a.ts', quote: 'LIMIT = 20' } },
			network: { ...network, summary, services: [{ ...SERVICE, why: 'It waits.[^wait]' }] },
		};

		return (await checkData(data, places)).problems;
	};

	it('is taken when the source of its sentence sets it, or the changed code of what ran', async () => {
		assert.deepEqual(await problemsOfNote('It waits 5 s.[^wait] It takes no more.[^limit]'), []);
		assert.deepEqual(await problemsOfNote('It waits 5 s.[^run]'), []);
	});

	it('is refused when only another line of the changed code holds the number', async () => {
		assert.deepEqual(await problemsOfNote('It moves within 20 ms.[^wait]'), [
			'network.summary: says "20 ms", which its sources do not hold; quote the line that sets it, or say it in words',
		]);
	});
});

describe('a title', () => {
	it('is refused with a mark, or with code that neither commit has', async () => {
		const titled = (title) => problemsOf({ architecture: { ...ARCHITECTURE, title } });

		assert.deepEqual(await titled('Read `load` first'), []);
		assert.deepEqual(await titled('Read `loadMenu` first'), [
			'architecture.title: names loadMenu, which neither commit has',
		]);
		assert.deepEqual(await titled('Move[^menu]'), [
			'architecture.title: is a title or a label, which carries no source; put the mark into the text about it',
		]);
	});
});

describe('a source', () => {
	it('is refused when its words are not in the file, or stand there more than once', async () => {
		assert.deepEqual(await problemsOfSource({ file: 'a.ts', quote: 'return three(menu);' }), [
			'sources.it: quotes words that a.ts does not hold in the head commit; copy them exactly',
		]);
		assert.deepEqual(await problemsOfSource({ file: 'a.ts', side: 'base', quote: 'return two(menu);' }), [
			'sources.it: quotes words that a.ts does not hold in the base commit; the head commit has them, so set "side":"head" if you mean that one',
		]);
		assert.deepEqual(await problemsOfSource({ file: 'none.ts', quote: 'return two' }), [
			'sources.it: names none.ts, which is not in the head commit',
		]);
	});

	it('is refused when nobody wrote its words', async () => {
		assert.deepEqual(await problemsOfSource({ says: 'It is twice as good now.', from: 'description' }), [
			'sources.it: quotes words that the description does not hold; copy them exactly',
		]);
		assert.deepEqual(await problemsOfSource({ says: 'It was not\n returned.', from: 'commits' }), []);
	});

	it('is refused when a file holds the words that it says are nowhere', async () => {
		assert.deepEqual(await problemsOfSource({ absent: 'two' }), [
			'sources.it: says that no other file holds "two", and a.ts does in line 2',
		]);
		assert.deepEqual(await problemsOfSource({ absent: 'two', except: ['a.ts'] }), []);
		assert.deepEqual(await problemsOfSource({ absent: 'two', except: ['a.ts', 'api.py'] }), [
			'sources.it: leaves out api.py, which does not hold "two" in the head commit',
		]);
	});

	it('is refused when it is an address that the project does not have', async () => {
		assert.deepEqual(await problemsOfSource({ link: 'https://invented.example.com/x', name: 'The guide' }), [
			'sources.it: names https://invented.example.com/x, which neither the project nor a package it installs has; run `prepare` first if a package names it, or leave it out',
		]);
	});

	it('is refused under a name that a mark cannot hold, or with the fields of no kind', async () => {
		assert.match(
			(await problemsWith('It moves.[^menu]', { run: PROVED_BY.menu })).join(),
			/sources\.run: needs another/,
		);
		assert.match(
			(await problemsWith('It moves.[^menu]', { 'A b': {} })).join('\n'),
			/sources\.A b: must have one of/,
		);
		assert.deepEqual(
			await problemsOf({ sources: [] }).then(([first]) => first),
			'sources: must be an object with a source for each name',
		);
	});
});

describe('prove', () => {
	it('gives a page the place that it found, and never one that the data claims', async () => {
		const { sources } = await prove();

		assert.deepEqual(sources.menu, {
			kind: 'code',
			name: 'a.ts, line 2',
			url: `https://github.com/octo/app/blob/${'b'.repeat(40)}/a.ts#L2-L2`,
			quote: 'return two(menu);',
			about: 'After the change.',
			place: { path: 'a.ts', side: 'head', line: 2 },
		});
		assert.deepEqual(sources.report, {
			kind: 'author',
			name: 'Issue #12',
			url: 'https://github.com/octo/app/issues/12',
			quote: 'Nothing opens when I press Menu.',
			about: 'The issue says this. The scripts did not check it.',
		});
	});

	it('pairs every sentence with the lines that prove it', async () => {
		const summary = 'It moves.[^menu] The menu was broken.[^report]';
		const { entries } = await prove({ architecture: { ...ARCHITECTURE, summary } });
		const found = entries.filter(({ path }) => path === 'architecture.summary');

		assert.deepEqual(
			found.map(({ text, evidence }) => [text, evidence.map(({ name }) => name)]),
			[
				['It moves.', ['a.ts, line 2, after the change']],
				['The menu was broken.', ['Issue #12, which a person wrote. The quoted words stand between >> and <<']],
			],
		);
		assert.match(found[0].evidence[0].text, /^ {2}1: function main\(\) \{\n> 2: \treturn two\(menu\);/);
		assert.deepEqual(found[0].files, ['a.ts']);
		assert.deepEqual(
			found.map(({ cites }) => cites),
			[['menu'], ['report']],
		);
	});

	it('shows an auditor each term as a whole, and each diagram with the code of its boxes', async () => {
		const { entries } = await prove();
		const term = entries.find(({ path }) => path === 'terms[0]');
		const diagram = entries.find(({ path }) => path === 'architecture.after');

		assert.match(term.text, /^parser\nsimple: Something that reads .*\ntechnical: .*\nexample: /);
		assert.match(
			diagram.text,
			/Boxes:\n- A \(function, changed\): Sends an address\.\n- B \(database, context\)\nArrows:\n- A -> B$/,
		);
		assert.match(diagram.evidence[0].text, /return two\(menu\);/);
		assert.deepEqual([term.isCompound, diagram.isCompound], [true, true]);
	});

	it('shows an auditor the drawing of a term with the term, and what proves it once', async () => {
		const [term] = GOOD.terms;
		const diagram = {
			title: 'Text and data',
			nodes: [
				{ id: 'a', label: 'Text', shape: 'document' },
				{ id: 'b', label: 'Data', shape: 'database' },
			],
			edges: [{ from: 'a', to: 'b' }],
			steps: [
				{ text: 'It reads.', boxes: ['a'] },
				{ text: 'It stores.', boxes: ['b'] },
			],
		};
		const { entries } = await prove({ terms: [{ ...term, diagram }] });
		const found = entries.filter(({ path }) => path.startsWith('terms['));

		assert.equal(found.length, 1);
		assert.match(
			found[0].text,
			/\ndiagram\.steps\[1\]\.text: It stores\.[\s\S]*\ndiagram: A drawing of the idea, "Text and data"/,
		);
		assert.deepEqual(found[0].cites, ['menu']);
	});

	it('shows an auditor the edits of callers, and the headings that no statement stands under', async () => {
		const { entries } = await prove();
		const paths = entries.map(({ path }) => path);

		assert.ok(paths.includes('contract.entries[0].calls'));
		assert.match(entries.find(({ path }) => path === 'bug-fix.headings').text, /- The menu did not open/);
		assert.ok(!paths.includes('terms.headings'));
	});

	it('says which statements rest on what ran, and counts what ran as no source with words', async () => {
		const { entries } = await prove();
		const { recorded, cites } = entries.find(({ path }) => path === 'network.summary');

		assert.deepEqual([recorded, cites], ['network', []]);
	});

	it('shows an auditor the setup that a measured page starts from, and not beside a command', async () => {
		const { covers, input, synthetic } = METHOD;
		const page = { covers, path: '/', steps: [], input, synthetic, leavesOut: 'The opening.' };
		const { entries } = await prove({
			scene: { about: 'One menu.', synthetic: true, set: 'window.menu.open()', ready: 'window.menu' },
			performance: { ...GOOD.performance, page },
		});
		const shownFor = (place) =>
			entries
				.find(({ path }) => path === place)
				.evidence.map(({ text }) => text)
				.join('\n');

		assert.match(shownFor('performance.page.leavesOut'), /window\.menu\.open\(\)/);
		assert.doesNotMatch(shownFor('performance.timing[0].leavesOut'), /window\.menu/);
	});

	it('names the place of each text that a page states as a fact, and of nothing else', async () => {
		const { paths } = await prove();

		assert.ok(['architecture.summary', 'code-tour.stops[0].note'].every((path) => paths.includes(path)));
		assert.ok(!paths.some((path) => /\.(?:title|command|file)$/.test(path)));
	});

	it('leads from the number of an issue to GitHub, and leaves the data as it was', async () => {
		const summary = 'It closes #12, not `#13`.[^menu]';
		const architecture = { ...ARCHITECTURE, summary };
		const { data, sources } = await prove({ architecture });

		assert.equal(data.architecture.summary, 'It closes #12[^gh-12], not `#13`.[^menu]');
		assert.equal(architecture.summary, summary);
		assert.equal(sources['gh-12'].url, 'https://github.com/octo/app/issues/12');
	});

	it('says what was searched, and refuses a search that is not complete', async () => {
		const changes = {
			sources: { ...PROVED_BY, it: { absent: 'load', except: ['api.py'] } },
			architecture: { ...ARCHITECTURE, summary: 'Nothing else calls it.[^it]' },
		};
		const { sources } = await prove(changes);

		assert.match(
			sources.it.about,
			/no file other than `api\.py` holds it\. The scripts searched 4 files\..* no file held it/,
		);

		const commits = {
			...PLACES.commits,
			search: async (...of) => ({ ...(await PLACES.commits.search(...of)), isComplete: false }),
		};
		const { problems } = await checkData({ ...GOOD, ...changes }, { ...PLACES, commits });

		assert.match(problems.join(), /sources\.it: cannot be proved, because not every file/);
	});

	it('makes an address that only the pull request adds no link', async () => {
		const link = 'https://docs.example.com/menu';
		const commits = (side) => ({ ...PLACES.commits, hasAddress: async (each) => each === side });
		const changes = {
			sources: { ...PROVED_BY, it: { link, name: 'The guide' } },
			architecture: { ...ARCHITECTURE, summary: 'It moves.[^menu] [^it]' },
		};

		assert.equal((await prove(changes, { commits: commits('base') })).sources.it.url, link);

		const { it: added } = (await prove(changes, { commits: commits('head') })).sources;

		assert.equal(added.url, undefined);
		assert.match(added.about, /This pull request adds the address, so it is not a link here/);
	});
});
