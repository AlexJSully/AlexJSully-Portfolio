import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MARKER, partsOf, withoutMarkers } from '../../lib/core/text/markers.mjs';
import { findPersonal } from '../../lib/core/text/private-data.mjs';
import { median } from '../../lib/measure/series.mjs';
import { ownerOf } from '../../lib/project/docs-hosts.mjs';
import { patternOf } from './glossary.mjs';
import { SKILL_SOURCES, SKILL_TERMS } from './skill-terms.mjs';

describe('SKILL_TERMS', () => {
	for (const { term, simple, technical, example } of SKILL_TERMS) {
		it(`explains "${term}" in three parts, the first of them without another term`, () => {
			assert.ok([simple, technical, example].every((part) => withoutMarkers(part).trim().endsWith('.')));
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

describe('what the skill puts on a page by itself', () => {
	it('holds nothing that the check for private data takes for the data of a person', () => {
		const texts = [...SKILL_TERMS, ...Object.values(SKILL_SOURCES)].flatMap((entry) =>
			Object.values(entry).filter((value) => typeof value === 'string'),
		);

		assert.ok(texts.length > SKILL_TERMS.length);
		assert.deepEqual(texts.flatMap(findPersonal), []);
	});
});

describe('the examples of SKILL_TERMS', () => {
	const numbersOf = (name) =>
		[...SKILL_TERMS.find(({ term }) => term === name).example.matchAll(/\d+/g)].map(([number]) => Number(number));

	it('gives the median and the mean that its numbers have', () => {
		const [, , , middle, mean] = numbersOf('median');
		const values = numbersOf('median').slice(0, 3);

		assert.equal(middle, median(values));
		assert.equal(mean, Math.round(values.reduce((sum, value) => sum + value, 0) / values.length));
	});

	it('gives the time that a frame has at its rate', () => {
		const [rate, ms] = numbersOf('frame rate');

		assert.equal(ms, Math.round(1000 / rate));
	});

	it('shows a short name that a commit can have', () =>
		assert.match(SKILL_TERMS.find(({ term }) => term === 'commit').example, /`[\da-f]{7}`/));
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
