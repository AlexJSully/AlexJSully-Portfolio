import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeMissing, holdsName, lettersOf, namesNotShown, quoteNames } from './code-names.mjs';

const LINES = 'if (hasFolder) {\n\tkeep(entry);\n}';
const FILE = `${LINES}\nfunction restart() {}\nconst max_size = 1;`;

describe('holdsName', () => {
	for (const [text, name, expected] of [
		['restart()', 'restart', true],
		['restarted()', 'restart', false],
		['--dry-run', '--dry-run', true],
		['a.b(c)', 'b(c)', true],
	]) {
		it(`says ${expected} for ${name} in ${text}`, () => assert.equal(holdsName(text, name), expected));
	}
});

describe('lettersOf', () => {
	it('gives every spelling of a name the same letters', () =>
		assert.deepEqual(['noColour2', 'no_colour2', '--No-Colour2'].map(lettersOf), Array(3).fill('nocolour2')));
});

describe('namesNotShown', () => {
	for (const [what, text, expected] of [
		['a name in backticks', '`restart` drops it.', ['restart']],
		['a call in backticks', 'Then `restart()` drops it.', ['restart']],
		['a word that opens a sentence with a small letter', 'An entry goes. restart drops it.', ['restart']],
		['a joined word of the file', 'It stops at max_size.', ['max_size']],
		['names that the lines hold', 'hasFolder turns true, and `keep` takes it.', []],
		['a joined word that is no code of the file', 'On macOS and an iPhone it is kept.', []],
		['a path, a command and a value in backticks', 'With `drafts/`, `npm run build` and `true`.', []],
		['a word after an abbreviation', 'It drops one, e.g. restart, or another, i.e. restart.', []],
		['ordinary words', 'One thing is left: restart it.', []],
	]) {
		it(`finds ${expected.join(', ') || 'nothing'} in ${what}`, () =>
			assert.deepEqual(namesNotShown(text, LINES, FILE), expected));
	}
});

describe('quoteNames', () => {
	for (const [text, expected] of [
		['hasFolder turns true.', '`hasFolder` turns true.'],
		['`hasFolder` turns true, and hasFolder stays.', '`hasFolder` turns true, and `hasFolder` stays.'],
		['Some are gone. keep takes it, to keep it.', 'Some are gone. `keep` takes it, to keep it.'],
		['On macOS it is kept.', 'On macOS it is kept.'],
		['It gives `isOn ? keep : entry` now. keep stays.', 'It gives `isOn ? keep : entry` now. `keep` stays.'],
		['It is kept.[^hasFolder] It stops.', 'It is kept.[^hasFolder] It stops.'],
	]) {
		it(`writes ${expected}`, () => assert.equal(quoteNames(text, LINES), expected));
	}
});

describe('describeMissing', () => {
	const content = 'load();\nsave();\n';

	it('says where in the file the names are that the lines do not hold', () => {
		assert.equal(
			describeMissing('It calls `load`, `save` and `drop`.', { file: 'a.js', lines: [1, 1], content }),
			'names save (first in line 2), drop, which lines 1 to 1 of a.js do not hold; point to the lines that do, or say it in words',
		);
		assert.equal(describeMissing('It calls `load`.', { file: 'a.js', lines: [1, 1], content }), null);
	});
});
