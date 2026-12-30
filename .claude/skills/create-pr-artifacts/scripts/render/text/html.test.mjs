import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	SYNTHETIC,
	capitalize,
	escapeHtml,
	fileUrl,
	handler,
	inlineCode,
	plural,
	renderSynthetic,
	scrollable,
} from './html.mjs';

describe('scrollable', () => {
	it('lets the keyboard reach an area, and names it', () => {
		assert.equal(
			scrollable('What "a" <printed>'),
			' tabindex="0" role="region" aria-label="What &quot;a&quot; &lt;printed&gt;"',
		);
	});
});

describe('escapeHtml and inlineCode', () => {
	it('escapes markup and quotes, and marks code', () => {
		assert.equal(escapeHtml(`<b a="1">'&`), '&lt;b a=&quot;1&quot;&gt;&#39;&amp;');
		assert.equal(inlineCode('Use `<Banner>` here'), 'Use <code translate="no">&lt;Banner&gt;</code> here');
	});

	it('leaves a place for the number of each source, but not in code', () => {
		assert.equal(
			inlineCode('It retries[^retry]. See `[^a]`.'),
			'It retries<sup data-cite="retry"></sup>. See <code translate="no">[^a]</code>.',
		);
	});
});

describe('capitalize', () => {
	it('changes the first letter alone, and takes an empty text', () => {
		assert.equal(capitalize('the API is slow'), 'The API is slow');
		assert.equal(capitalize(''), '');
	});
});

describe('plural', () => {
	it('adds an s for any count but one', () => {
		assert.equal(plural(1, 'file'), '1 file');
		assert.equal(plural(1200, 'file'), '1,200 files');
	});
});

describe('fileUrl', () => {
	it('links to lines at a commit and encodes the path', () => {
		assert.equal(
			fileUrl('octo/app', 'abc', 'src/[id]/a b.ts', [3, 9]),
			'https://github.com/octo/app/blob/abc/src/%5Bid%5D/a%20b.ts#L3-L9',
		);
	});
});

describe('renderSynthetic', () => {
	it('puts the same mark before what is synthetic, and sets code as code', () => {
		assert.equal(
			renderSynthetic('The answers of `rates`.'),
			`<p class="synthetic">${SYNTHETIC} <span>The answers of <code translate="no">rates</code>.</span></p>`,
		);
	});
});

describe('handler', () => {
	it('runs each function with the event, and leaves out its comments and indentation', () => {
		const value = handler(
			function one(event) {
				// Why it does so.
				event.count += 1;
			},
			function two(event) {
				event.text = "a < 'b'";
			},
		);

		assert.doesNotMatch(value, /Why it does so|\t|[<>"]/);

		const event = { count: 1 };
		const code = value
			.replaceAll('&#39;', "'")
			.replaceAll('&quot;', '"')
			.replaceAll('&lt;', '<')
			.replaceAll('&gt;', '>')
			.replaceAll('&amp;', '&');

		new Function('event', code)(event);
		assert.deepEqual(event, { count: 2, text: "a < 'b'" });
	});
});
