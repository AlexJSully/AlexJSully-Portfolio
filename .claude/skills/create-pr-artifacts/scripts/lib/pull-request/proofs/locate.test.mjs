import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitsOf } from '../../../test-support/commits.mjs';
import { FAKE_CREDENTIALS, FAKE_SECRET } from '../../../test-support/fake-secret.mjs';
import { REQUEST } from '../../../test-support/forms.mjs';
import { cut, locate, numberedLines } from './locate.mjs';

const CODE = [
	'function load() {',
	'\tif (cached) {',
	'\t\treturn  cached;',
	'\t}',
	'',
	'\treturn read();',
	'}',
	'}',
].join('\n');
const FILES = {
	'head:a.ts': CODE,
	'head:key.ts': `const apiKey = "${FAKE_SECRET}";`,
	'head:long.ts': `const all = [${'1, '.repeat(200)}]; // the end`,
};

const find = (source, options) => locate(source, { pull: REQUEST, commits: commitsOf(FILES, options) });

describe('locate', () => {
	it('finds lines that follow each other, whose first and last may be a part, however they are indented', async () => {
		const { source, evidence } = await find({ file: 'a.ts', quote: '(cached) {\nreturn cached;\n}' });

		assert.equal(source.name, 'a.ts, lines 2 to 4');
		assert.match(source.url, /\/a\.ts#L2-L4$/);
		assert.equal(source.quote, 'if (cached) {\n\treturn  cached;\n}');
		assert.match(evidence.text, /^ {2}1: function load\(\) \{\n> 2: /);
	});

	it('refuses words that mean several places, and too many lines', async () => {
		assert.match(await find({ file: 'a.ts', quote: 'cached' }), /stand at lines 2, 3 of a\.ts; quote more/);
		assert.match(await find({ file: 'a.ts', quote: CODE }), /quotes 8 lines, and up to 5 are allowed/);
		assert.match(await find({ file: 'a.ts', quote: 'load\nreturn cached;' }), /does not hold/);
	});

	it('refuses a file outside the project', async () => {
		assert.equal(
			await find({ file: '../a.ts', quote: 'return' }),
			'names ../a.ts, which is not in the head commit',
		);
	});

	it('never quotes a private value, nor a line that is too long to read', async () => {
		const { source, evidence } = await find({ file: 'key.ts', quote: 'const apiKey' });

		assert.ok(![source.quote, evidence.text].join().includes(FAKE_SECRET));
		assert.equal((await find({ file: 'long.ts', quote: 'const all = [1' })).source.quote, 'const all = [1');
	});

	it('shows an auditor the quoted words that stand where a long line is cut', async () => {
		const { evidence } = await find({ file: 'long.ts', quote: '// the end' });

		assert.match(
			evidence.text,
			/^> 1: const all = \[1, [\s\S]*\nLong lines are cut above\. The quoted words:\n\/\/ the end$/,
		);
	});

	it('finds words in the title, and names an issue of another repository in full', async () => {
		const pull = { ...REQUEST, issues: [{ name: 'octo/site#3', title: 'Menu', body: 'It is shut all day.' }] };
		const commits = commitsOf(FILES);

		assert.equal(
			(await locate({ says: 'Open the menu', from: 'title' }, { pull, commits })).source.name,
			'Title of #7',
		);

		const { source } = await locate({ says: 'It is shut all day.', from: 'issue' }, { pull, commits });

		assert.deepEqual([source.name, source.url], ['Issue octo/site#3', 'https://github.com/octo/site/issues/3']);
	});

	it('does not look for words in an issue that nobody could read', async () => {
		const pull = { ...REQUEST, issues: [{ name: 'octo/app#12', problem: 'HTTP 404' }] };

		assert.match(
			await locate({ says: 'Nothing opens', from: 'issue' }, { pull, commits: commitsOf({}) }),
			/the issue does not hold/,
		);
	});

	it('claims nothing about the files before the change when not all of them were searched', async () => {
		const { search, ...commits } = commitsOf({ 'base:a.py': 'old()', 'head:a.py': 'new()' });
		const partly = async (side, words) => ({ ...(await search(side, words)), isComplete: side === 'head' });

		assert.match(
			await locate({ absent: 'old' }, { pull: REQUEST, commits: { ...commits, search: partly } }),
			/cannot be proved, because not every file/,
		);
	});

	it('says how many files had the words before', async () => {
		const commits = commitsOf({ 'base:a.py': 'old()', 'head:a.py': 'new()' });
		const { source, evidence } = await locate({ absent: 'old' }, { pull: REQUEST, commits });

		assert.match(source.about, /After the change, no file holds it\. .* Before the change, 1 file held it\./);
		assert.match(evidence.text, /before the change: a\.py, line 1$/);
	});
});

describe('cut', () => {
	it('says how many lines it leaves out, and leaves a short text as it is', () => {
		assert.equal(cut('1\n2\n3', 2), '1\n2\n(1 more line)');
		assert.equal(cut('1\n2', 2), '1\n2');
	});
});

describe('locate, for documentation', () => {
	const QUOTE = 'takes what could not be handled';
	const PAGE = {
		title: 'Queues',
		text: `First.\nA queue that takes what could not\nbe handled. Last.`,
		date: '2026-01-02',
	};

	/** Finds a source on a page of documentation, and notes the addresses that were read. */
	const findDocs = async (source, { page = PAGE, addresses = [] } = {}) => {
		const read = [];
		const docs = {
			read: async (address, allows) => {
				read.push(address);
				assert.equal(await allows(address), true);

				return typeof page === 'string' ? page : { url: address, ...page };
			},
		};
		const found = await locate(source, { pull: REQUEST, commits: commitsOf({}, { addresses }), docs });

		return { found, read };
	};

	it('takes the words, the title and the day from the page, and shows an auditor what stands around them', async () => {
		const { found } = await findDocs({ docs: 'https://www.rabbitmq.com/docs/dlx', quote: QUOTE });

		assert.deepEqual(found.source, {
			kind: 'docs',
			name: 'Queues',
			url: 'https://www.rabbitmq.com/docs/dlx',
			quote: QUOTE,
			about: 'Documentation of RabbitMQ. The scripts read these words there on 2026-01-02.',
		});
		assert.equal(found.evidence.text, 'First.\nA queue that >>takes what could not\nbe handled<<. Last.');
	});

	it('takes a page below an address that the project names, and does not call it official', async () => {
		const source = { docs: 'https://docs.example.com/queues/dead', quote: QUOTE };
		const { found } = await findDocs(source, { addresses: ['https://docs.example.com/queues'] });

		assert.match(found.source.about, /^A site that the project or a package it installs names\. /);
	});

	it('opens no page of a site that nobody vouches for, and none with a private value in its address', async () => {
		for (const [docs, expected] of [
			['https://blog.example.com/queues', /which is no official documentation that the scripts know/],
			[
				`https://git-scm.com/docs/${FAKE_CREDENTIALS['a GitHub token']}`,
				/in its address, so the page was not opened/,
			],
		]) {
			const { found, read } = await findDocs({ docs, quote: QUOTE });

			assert.match(found, expected);
			assert.deepEqual(read, []);
		}
	});

	it('refuses words that the page does not hold, and says what is wrong with a page', async () => {
		const docs = 'https://git-scm.com/docs/git';

		assert.equal(
			(await findDocs({ docs, quote: 'takes what was not handled' })).found,
			`quotes words that ${docs} does not hold; open the page and copy them exactly`,
		);
		assert.equal(
			(await findDocs({ docs, quote: QUOTE }, { page: 'answers with 404' })).found,
			`names ${docs}, which answers with 404`,
		);
	});
});

describe('numberedLines', () => {
	it('marks the lines that are meant, and shows some around them', () => {
		assert.equal(numberedLines('a\nb\nc\nd', [2, 3], 1), '  1: a\n> 2: b\n> 3: c\n  4: d');
		assert.equal(numberedLines('a\nb', [1, 1], 0), '> 1: a');
	});
});
