import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { READABLE, contrast, difference, parseColour } from '../../lib/core/colour/colour.mjs';
import { TINTED } from './chip.mjs';
import { DEFAULTS, LEAST_DIFFERENCE, SURFACES, SYNTAX_KINDS, pickGroupColours } from './group-colours.mjs';

const GROUPS = Object.keys(DEFAULTS.light);
const OWN = {
	named: { new: '#00a35c', removed: '#d6004b', changed: '#3355ff', attention: '#ff9900' },
	palette: ['#8f3fd1', '#007a9c', '#a85b00', '#c0168f'],
	syntax: { keyword: '#aa00aa' },
};
const between = (colours, one, other) => contrast(parseColour(colours[one]), parseColour(colours[other]));

/** Checks that all text can be read, and that no two groups look the same. */
function checkSet(theme, { colours }) {
	const surfaces = { ...SURFACES[theme], ...colours };

	for (const group of TINTED) {
		for (const back of ['page', 'card', 'inset', `${group}-bg`]) {
			assert.ok(between(surfaces, group, back) >= READABLE, `${theme} ${group} on ${back}`);
		}
	}

	for (const kind of SYNTAX_KINDS) {
		for (const back of ['card', 'inset', 'new-bg', 'removed-bg', 'changed-bg']) {
			assert.ok(between(surfaces, `syntax-${kind}`, back) >= READABLE, `${theme} ${kind} on ${back}`);
		}
	}

	assert.ok(between(colours, 'on-attention', 'attention') >= READABLE);

	for (const [index, one] of GROUPS.entries()) {
		for (const other of GROUPS.slice(index + 1)) {
			const apart = difference(parseColour(colours[one]), parseColour(colours[other]));

			assert.ok(apart >= LEAST_DIFFERENCE, `${theme}: ${one} and ${other} are ${apart} apart`);
		}
	}
}

describe('pickGroupColours', () => {
	for (const theme of ['light', 'dark']) {
		it(`keeps the standard colours readable and apart in the ${theme} theme`, () => {
			const picked = pickGroupColours(SURFACES[theme], null);

			assert.deepEqual(picked.own, []);
			checkSet(theme, picked);
		});

		it(`takes the colours of a project in the ${theme} theme, readable and apart`, () => {
			const picked = pickGroupColours(SURFACES[theme], OWN);

			[...Object.keys(OWN.named), 'made', 'worse'].forEach((group) =>
				assert.ok(picked.own.includes(group), group),
			);
			checkSet(theme, picked);
		});
	}

	it('gives a readable set, apart from each other, for any few colours of a project', () => {
		for (const named of [
			{ new: '#00666b' },
			{ removed: '#ff8800', attention: '#ff8800' },
			{ changed: '#7a28c4' },
		]) {
			checkSet('light', pickGroupColours(SURFACES.light, { named, palette: ['#116329', '#ff00ff'], syntax: {} }));
			checkSet('dark', pickGroupColours(SURFACES.dark, { named, palette: ['#116329', '#ff00ff'], syntax: {} }));
		}
	});

	it('keeps the standard colour of a group whose colour is that of another group, and of that group alone', () => {
		const picked = pickGroupColours(SURFACES.light, { ...OWN, named: { ...OWN.named, changed: OWN.named.new } });

		assert.equal(picked.own.includes('new'), true);
		assert.equal(picked.own.includes('changed'), false);
		assert.equal(picked.colours.changed, DEFAULTS.light.changed);
		checkSet('light', picked);
	});

	it('takes a colour without a telling name only for the group of its hue', () => {
		const { own } = pickGroupColours(SURFACES.light, { named: {}, palette: ['#8f3fd1'], syntax: {} });

		assert.deepEqual(own, ['made']);
	});

	it('takes no warning colour on which neither dark nor light text can be read', () => {
		const tokens = { named: { attention: '#ea580c' }, palette: [], syntax: {} };

		for (const theme of ['light', 'dark']) {
			const picked = pickGroupColours(SURFACES[theme], tokens);

			assert.equal(picked.own.includes('attention'), false);
			checkSet(theme, picked);
		}
	});
});
