import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL, SOURCES } from '../../test-support/pull-request.mjs';
import { keysOf, keysOnPath, namedSources } from './keys.mjs';

const RUN = { ...PULL, sources: SOURCES, terms: [], scene: { about: 'one map', set: 'look(30)' } };
const FORM = {
	chosen: 'asked',
	note: 'Adds a parser.[^retry]',
	timing: [{ name: 'Start', command: 'node a.js', perRun: 'Once.' }],
};
const STATED = ['performance.note', 'performance.timing[0].perRun', 'scene.about', 'architecture.summary'];
const keys = (form = {}, run = {}, name = 'performance') =>
	keysOf(name, { ...RUN, ...run }, { ...FORM, ...form }, STATED);

/** Returns whether a page can stay, and whether what was measured for it can. */
function compare(form, run) {
	const [one, other] = [keys(), keys(form, run)];

	return [one.key === other.key, one.measureKey === other.measureKey];
}

describe('namedSources', () => {
	it('returns only the sources that a text names', () => {
		const named = namedSources([{ a: ['Tried again.[^retry]'] }, { b: 'It says so.[^why]' }], SOURCES);

		assert.deepEqual(Object.keys(named), ['retry', 'why']);
	});
});

describe('keysOnPath', () => {
	it('gives the keys and the places in lists, from the outside in', () => {
		assert.deepEqual(keysOnPath('architecture.walk[0].before'), ['architecture', 'walk', '0', 'before']);
		assert.deepEqual(keysOnPath('[2].name'), ['2', 'name']);
	});
});

describe('keysOf', () => {
	it('gives the same keys for the same data', () => assert.deepEqual(compare(), [true, true]));

	it('keeps what was measured when only a statement, its source, a term or the model is another', () => {
		const [timing] = FORM.timing;

		assert.deepEqual(compare({ note: 'Adds one.[^why]' }), [false, true]);
		assert.deepEqual(compare({ timing: [{ ...timing, perRun: 'Twice.' }] }), [false, true]);
		assert.deepEqual(compare({}, { scene: { ...RUN.scene, about: 'a map' } }), [false, true]);
		assert.deepEqual(compare({}, { sources: {} }), [false, true]);
		assert.deepEqual(compare({}, { terms: [{ term: 'x' }] }), [false, true]);
		assert.deepEqual(compare({}, { madeWith: { model: 'Model 2' } }), [false, true]);
	});

	it('measures again when what runs, the commit or the starting point is another', () => {
		const [timing] = FORM.timing;

		assert.deepEqual(compare({ timing: [{ ...timing, command: 'node b.js' }] }), [false, false]);
		assert.deepEqual(compare({}, { headSha: 'c' }), [false, false]);
		assert.deepEqual(compare({}, { scene: { ...RUN.scene, set: 'look(9)' } }), [false, false]);
		assert.deepEqual(compare({}, { app: null }), [false, false]);
		assert.deepEqual(compare({}, { added: [{ path: 'fixture.json', text: '{}' }] }), [false, false]);
	});

	it('keeps what was measured when another reason than the wish of the user is given for the artifact', () => {
		assert.deepEqual(compare({ chosen: 'It shows the time.' }), [false, true]);
	});

	it('films a demo again for every text but its summary and its reason, since the video shows them', () => {
		const stated = ['demo.summary', 'demo.scenes[0].note'];
		const keyOf = (form) => keysOf('demo', RUN, form, stated).measureKey;
		const form = { summary: 'It opens.', scenes: [{ note: 'Press it.' }] };

		assert.equal(keyOf({ ...form, summary: 'It is open.' }), keyOf(form));
		assert.equal(keyOf({ ...form, chosen: 'It moves.' }), keyOf({ ...form, chosen: 'asked' }));
		assert.notEqual(keyOf({ ...form, scenes: [{ note: 'Press Menu.' }] }), keyOf(form));
	});
});
