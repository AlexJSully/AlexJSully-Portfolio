import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL, SOURCES } from '../../test-support/pull-request.mjs';
import { createCitations, escapeMarkdown, fence, fold } from './markdown.mjs';

describe('escapeMarkdown', () => {
	it('escapes markup on one line, and turns an address or a name into code', () => {
		assert.equal(escapeMarkdown('a *b*\n<c> `d*`'), 'a \\*b\\* \\<c\\> `d*`');
		assert.equal(escapeMarkdown('@octocat and www.example.com/a_b'), '`@octocat` and `www.example.com/a_b`');
	});
});

describe('code in Markdown', () => {
	it('keeps two parts of code apart, and an entity as it was written', () => {
		assert.equal(escapeMarkdown('`a`@octocat'), '`a` `@octocat`');
		assert.equal(escapeMarkdown('@octo@cat &lt;b&gt;'), '`@octo@cat` \\&lt;b\\&gt;');
	});

	it('quotes code that holds backticks inside more of them', () => {
		const { cite, list } = createCitations(PULL, {
			why: { ...SOURCES.retry, quote: 'say ``@octocat`` twice', file: 'a.md', from: 1, to: 1 },
		});

		cite('One[^why].');
		assert.match(list()[0], /``` say ``@octocat`` twice ```/);
	});

	it('puts no full stop between what a source is and its words', () => {
		const { cite, list } = createCitations(PULL, {
			why: { ...SOURCES.retry, quote: 'retry()', about: 'After the change.' },
			bare: { ...SOURCES.retry, quote: '', about: 'After the change.' },
		});

		cite('One[^why], two[^bare].');
		assert.match(list()[0], /After the change: `` retry\(\) ``$/);
		assert.match(list()[1], /After the change\.$/);
	});
});

describe('fence and fold', () => {
	it('uses more backticks than the text holds', () => {
		assert.equal(fence('a ```` b\n', 'sh'), '`````sh\na ```` b\n`````');
		assert.equal(fence('a'), '```\na\n```');
	});

	it('escapes the line that opens it', () => {
		assert.equal(fold('<a>', 'b'), '<details><summary>&lt;a&gt;</summary>\n\nb\n\n</details>');
	});
});

describe('createCitations', () => {
	it('gives a source one number wherever it is named, and lists what was named', () => {
		const { cite, list } = createCitations(PULL, SOURCES);

		assert.match(cite('One[^why]. Two[^none].'), /One<sup>\[1\]\(.*\/pull\/7\)<\/sup>\. Two<sup>2<\/sup>\./);
		assert.match(cite('Again[^why].'), /<sup>\[1\]/);
		assert.deepEqual(
			list().map((line) => line.slice(0, 20)),
			['[Description of \\#7]', 'Search for `retryOnc'],
		);
	});

	it('keeps what looks like the mark of a source but names none', () => {
		const { cite, list } = createCitations(PULL, SOURCES);

		assert.equal(cite('`[^retry]` and [^a-z] and [^toString]'), '`[^retry]` and \\[^a-z\\] and \\[^toString\\]');
		assert.deepEqual(list(), []);
	});

	it('leads to no other site from a number, and says in the list that it is external', () => {
		const { cite, list } = createCitations(PULL, SOURCES);

		assert.equal(cite('See[^docs].'), 'See<sup>1</sup>.');
		assert.match(list()[0], /\(external: not checked, and may be dangerous\)/);
	});
});
