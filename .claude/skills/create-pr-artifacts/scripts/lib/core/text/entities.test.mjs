import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodeEntities } from './entities.mjs';

describe('decodeEntities', () => {
	it('reads a character by its name and by its number, with or without the semicolon of a number', () => {
		assert.equal(decodeEntities('a &lt; b &amp;&nbsp;c &#8804; d &#x2264; e'), 'a < b & c ≤ d ≤ e');
		assert.equal(decodeEntities('&#102etch&#X28'), 'fetch(');
	});

	it('reads letters with an accent, brackets and the kinds of space', () => {
		assert.equal(
			decodeEntities('caf&eacute; &Eacute;t&eacute; &lbrace;x&rbrace;&ensp;&lsqb;0&rsqb;'),
			'café Été {x} [0]',
		);
	});

	it('reads each one once, so that text about an entity stays that text', () => {
		assert.equal(decodeEntities('&amp;lt; and &amp;#60;'), '&lt; and &#60;');
	});

	it('keeps what is no character', () => {
		assert.equal(
			decodeEntities('&unknown; &constructor; &#9999999; R&D'),
			'&unknown; &constructor; &#9999999; R&D',
		);
	});
});
