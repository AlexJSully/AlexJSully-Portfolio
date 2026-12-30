import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MARKER, partsOf, withoutMarkers } from '../../lib/core/text/markers.mjs';
import { ownerOf } from '../../lib/project/docs-hosts.mjs';
import { patternOf } from './glossary.mjs';
import { SKILL_SOURCES, SKILL_TERMS } from './skill-terms.mjs';

describe('SKILL_TERMS', () => {
	for (const { term, simple, technical, example, madeUp } of SKILL_TERMS) {
		it(`explains "${term}" in three parts, the first of them without another term`, () => {
			assert.ok([simple, technical, example].every((part) => withoutMarkers(part).trim().endsWith('.')));
			assert.equal(typeof madeUp, 'boolean');
			assert.doesNotMatch(simple, /`/);

			for (const other of SKILL_TERMS) {
				assert.ok(!patternOf(other).test(simple), `it uses "${other.term}"`);
			}
		});

		it(`proves every sentence that defines "${term}"`, () => {
			for (const { text, ids } of partsOf(technical)) {
				assert.ok(ids.length > 0 && ids.every((id) => Object.hasOwn(SKILL_SOURCES, id)), text);
			}
		});
	}
});

describe('SKILL_SOURCES', () => {
	it('quotes official documentation, and holds nothing that no definition names', () => {
		const named = new Set(
			SKILL_TERMS.flatMap(({ technical }) => [...technical.matchAll(MARKER)].map(([, id]) => id)),
		);

		assert.deepEqual(Object.keys(SKILL_SOURCES).toSorted(), [...named].toSorted());

		for (const { url, quote, name } of Object.values(SKILL_SOURCES)) {
			assert.ok(ownerOf(url), url);
			assert.ok(quote.length >= 20 && name, url);
		}
	});
});
