import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { READABLE, contrast, difference, hueDifference, parseColour } from '../../lib/core/colour/colour.mjs';
import { TINTED } from './chip.mjs';
import { DEFAULTS, LEAST_DIFFERENCE, SURFACES, SYNTAX_KINDS, pickGroupColours } from './group-colours.mjs';

const GROUPS = Object.keys(DEFAULTS.light);
const OWN = {
	named: {
		better: '#00718f',
		worse: '#c81e1e',
		new: '#00a35c',
		removed: '#5c0f1c',
		changed: '#3355ff',
		attention: '#ff9900',
	},
	palette: ['#8f3fd1', '#c0168f'],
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
		for (const back of ['card', 'inset', 'new-bg', 'removed-bg', 'changed-bg', 'new-mark', 'removed-mark']) {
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

			[...Object.keys(OWN.named), 'made'].forEach((group) => assert.ok(picked.own.includes(group), group));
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

	it('shows what is wrong in red and what is right in blue or green, with and without the colours of a project', () => {
		const [red, green, blue] = ['#ff0000', '#00ff00', '#0000ff'].map((colour) => parseColour(colour));
		const none = { palette: [], syntax: {} };

		for (const theme of ['light', 'dark']) {
			for (const named of [{}, { worse: '#d32f2f' }, { removed: '#c62828' }, { removed: '#ff5f56' }]) {
				const { colours } = pickGroupColours(SURFACES[theme], { ...none, named });
				const [better, worse, removed] = ['better', 'worse', 'removed'].map((name) =>
					parseColour(colours[name]),
				);

				assert.ok(hueDifference(worse, red) < 12, `${theme} ${JSON.stringify(named)}: ${colours.worse}`);
				assert.ok(hueDifference(removed, red) < 20, `${theme} ${JSON.stringify(named)}: ${colours.removed}`);
				assert.ok(Math.min(hueDifference(better, green), hueDifference(better, blue)) < 60, colours.better);
				checkSet(theme, { colours });
			}
		}
	});

	it('puts a colour behind a word that differs which stands out from that of its line', () => {
		for (const theme of ['light', 'dark']) {
			const { colours } = pickGroupColours(SURFACES[theme]);

			for (const group of ['new', 'removed']) {
				const [mark, line] = [`${group}-mark`, `${group}-bg`].map((name) => parseColour(colours[name]));

				assert.ok(difference(mark, line) >= 0.05, `${theme} ${group}: ${difference(mark, line)}`);
				assert.ok(contrast(parseColour(SURFACES[theme].fg), mark) >= READABLE, `${theme} ${group}`);
			}
		}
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
