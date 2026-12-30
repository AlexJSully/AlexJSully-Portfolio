import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { colourCode, dedent, holdCode } from './code.mjs';
import { escapeHtml } from './html.mjs';

/** Colours code, and returns it with what could have colours. */
function colour(html, words) {
	const wanted = [];

	colourCode(html, {}, wanted);

	return { wanted, html: colourCode(html, { [wanted[0].key]: words }) };
}

describe('colourCode', () => {
	it('colours words and changes no letter, with marks and escaped letters inside of them', () => {
		const text = 'if (a < "b&c") go;';
		const { html, wanted } = colour(
			holdCode(
				{ path: 'a.ts', side: 'head', line: 3 },
				escapeHtml(text).replace('b&amp;c', 'b<mark>&amp;c</mark>'),
			),
			'0+2keyword 8+5string',
		);

		assert.equal(
			html,
			'<span class="hl-ke">if</span> (a &lt; <span class="hl-st">&quot;b</span><mark><span class="hl-st">&amp;c</span></mark><span class="hl-st">&quot;</span>) go;',
		);
		assert.deepEqual(wanted, [{ key: wanted[0].key, path: 'a.ts', text, side: 'head', line: 3 }]);
	});

	it('leaves code without colours as it is, and keeps nothing of what held it', () => {
		assert.equal(colourCode(`<pre>${holdCode({ path: 'a.ts' }, 'a &lt; b')}</pre>`), '<pre>a &lt; b</pre>');
	});

	it('tells the same words in two places apart', () => {
		const wanted = [];
		const at = (line) => holdCode({ path: 'a.ts', side: 'head', line }, 'x');

		colourCode(`${at(1)}${at(2)}`, {}, wanted);
		assert.notEqual(wanted[0].key, wanted[1].key);
	});
});

describe('dedent', () => {
	it('turns tabs into spaces, and takes away what every line with text shares', () => {
		assert.deepEqual(dedent(['\t\ta', '', '\t\t\tb\tc']), ['a', '', '    b\tc']);
		assert.deepEqual(dedent(['']), ['']);
	});
});
