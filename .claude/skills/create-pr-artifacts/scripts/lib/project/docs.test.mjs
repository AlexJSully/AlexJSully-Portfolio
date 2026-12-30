import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { findWords, openDocs } from './docs.mjs';

const ADDRESS = 'https://docs.example.com/queues';
const PAGE = `<!doctype html><html><head><title>Queues &amp; topics</title><style>.a{}</style></head><body>
<h2 id="dead-letter">Dead letters</h2><!-- hidden words -->
<p>A <b>dead-letter</b> queue takes what could&#8217;t be&nbsp;handled.</p><script>secretWords()</script>
<a name=caf%C3%A9></a></body></html>`;
const HTML = { headers: { 'content-type': 'text/html; charset=utf-8' } };
const everywhere = async () => true;
const dirs = [];

/** Opens the documentation of a new run, whose sites give these answers by address. */
function open(answers, dir = mkdtempSync(join(tmpdir(), 'docs-test-'))) {
	const asked = [];

	dirs.push(dir);

	return {
		dir,
		asked,
		docs: openDocs(
			{ dir },
			{
				today: '2026-01-02',
				request: async (url, options) => {
					asked.push({ url, options });

					return answers[url]();
				},
			},
		),
	};
}

const moved = (location) => () => new Response(null, { status: 302, headers: { location } });

after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('openDocs', () => {
	it('returns what a reader sees on a page, and when it was read', async () => {
		const { docs } = open({ [ADDRESS]: () => new Response(PAGE, HTML) });
		const { url, title, text, places, date } = await docs.read(ADDRESS, everywhere);

		assert.deepEqual([url, title, date], [ADDRESS, 'Queues & topics', '2026-01-02']);
		assert.equal(text, 'Dead letters\nA dead-letter queue takes what could’t be handled.');
		assert.ok(places.includes('dead-letter'));
	});

	it('reads a page whose attributes, elements and characters are less usual', async () => {
		const page =
			'<html><body><head-line>Limits</head-line><p title="a > b">x &le; 5&sup2;, y &ne; 3</p><style-guide>Use&shy;ful</style-guide></body></html>';
		const { docs } = open({ [ADDRESS]: () => new Response(page, HTML) });

		assert.equal((await docs.read(ADDRESS, everywhere)).text, 'Limits\nx ≤ 5², y ≠ 3\nUseful');
	});

	it('reads the letters of a page as its site says they are written', async () => {
		const headers = { 'content-type': 'text/html; charset=iso-8859-1' };
		const { docs } = open({ [ADDRESS]: () => new Response(Buffer.from('<p>caf\xe9</p>', 'latin1'), { headers }) });

		assert.equal((await docs.read(ADDRESS, everywhere)).text, 'café');
	});

	it('asks once for a page, whatever place in it is meant, and never again in the same run', async () => {
		const { docs, asked, dir } = open({ [ADDRESS]: () => new Response(PAGE, HTML) });

		assert.equal((await docs.read(`${ADDRESS}#dead-letter`, everywhere)).url, `${ADDRESS}#dead-letter`);
		await docs.read(ADDRESS, everywhere);
		assert.equal((await open({}, dir).docs.read(ADDRESS, everywhere)).title, 'Queues & topics');
		assert.equal(asked.length, 1);
	});

	it('sends the address alone, without a cookie, a referrer or a name', async () => {
		const { docs, asked } = open({ [ADDRESS]: () => new Response(PAGE, HTML) });

		await docs.read(`${ADDRESS}#dead-letter`, everywhere);

		const [{ url, options }] = asked;

		assert.equal(url, ADDRESS);
		assert.equal(options.credentials, 'omit');
		assert.deepEqual(Object.keys(options.headers).toSorted(), ['accept', 'accept-language', 'user-agent']);
		assert.equal(options.body, undefined);
	});

	it('follows a page to a site that is allowed, and to no other', async () => {
		const there = 'https://docs.example.com/new/queues';
		const { docs } = open({ [ADDRESS]: moved('/new/queues'), [there]: () => new Response(PAGE, HTML) });

		assert.equal((await docs.read(ADDRESS, everywhere)).url, there);

		for (const target of ['https://other.example.org/', 'http://docs.example.com/queues']) {
			const { docs: led, asked } = open({ [ADDRESS]: moved(target) });

			assert.match(
				await led.read(ADDRESS, async (url) => url.startsWith('https://docs.')),
				new RegExp(`^leads to ${target} by now`),
			);
			assert.equal(asked.length, 1);
		}
	});

	it('gives up on addresses that lead to each other', async () => {
		const { docs } = open({ [ADDRESS]: moved(ADDRESS) });

		assert.match(await docs.read(ADDRESS, everywhere), /without an end/);
	});

	for (const [what, answer, expected] of [
		['a page that is gone', () => new Response('', { status: 404 }), /^answers with 404$/],
		[
			'a file that is no text',
			() => new Response('x', { headers: { 'content-type': 'application/pdf' } }),
			/^is application\/pdf, and only/,
		],
		['a page that is too large', () => new Response('x'.repeat(9 * 1024 * 1024), HTML), /^is larger than 8 MB/],
		[
			'a site that does not answer',
			() => {
				throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
			},
			/^could not be read \(fetch failed, ENOTFOUND\)/,
		],
	]) {
		it(`says what is wrong with ${what}, and asks again in the next build`, async () => {
			const { docs, dir } = open({ [ADDRESS]: answer });

			assert.match(await docs.read(ADDRESS, everywhere), expected);

			const next = open({ [ADDRESS]: () => new Response(PAGE, HTML) }, dir);

			assert.equal((await next.docs.read(ADDRESS, everywhere)).title, 'Queues & topics');
		});
	}

	it('refuses a place that a page does not have, however it is written', async () => {
		const { docs } = open({ [ADDRESS]: () => new Response(PAGE.replace('caf%C3%A9', 'café'), HTML) });

		assert.equal((await docs.read(`${ADDRESS}#caf%C3%A9`, everywhere)).title, 'Queues & topics');
		assert.match(await docs.read(`${ADDRESS}#dead`, everywhere), /^has no place "#dead"/);
		assert.match(await docs.read(`${ADDRESS}#100%`, everywhere), /^has no place "#100%"/);
	});

	it('takes a page of plain text as it is, under its address', async () => {
		const { docs } = open({
			[ADDRESS]: () => new Response('RFC 1: a <b> c', { headers: { 'content-type': 'text/plain' } }),
		});
		const { title, text } = await docs.read(ADDRESS, everywhere);

		assert.deepEqual([title, text], [ADDRESS, 'RFC 1: a <b> c']);
	});
});

describe('findWords', () => {
	const text = 'It’s a “dead\u2011letter”\nqueue\u2026 and more.';

	it('finds words whose spaces, quotation marks and hyphens are typed another way', () => {
		const { start, end } = findWords(text, 'It\'s a "dead-letter" queue...');

		assert.equal(text.slice(start, end), 'It’s a “dead\u2011letter”\nqueue\u2026');
	});

	it('finds whole words only, further on where the first place splits one', () => {
		const page = 'It is unsafe for use. It is safe for users. It is safe for use.';

		assert.equal(findWords('It is unsafe for concurrent use.', 'safe for concurrent use'), null);
		assert.equal(findWords(page, 'safe for use')?.start, page.lastIndexOf('safe'));
		assert.deepEqual(findWords('配列を返す関数', '返す'), { start: 3, end: 5 });
	});

	it('finds nothing where one word differs, in another case, or without a word', () => {
		for (const words of ['a "dead-letter" stack', 'and More', ' ']) {
			assert.equal(findWords(text, words), null, words);
		}
	});
});
