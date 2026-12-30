import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { READABLE, contrast, parseColour } from '../../lib/core/colour/colour.mjs';
import { POLICY, pageProblems } from '../../lib/core/text/guard.mjs';
import { TINTED } from './chip.mjs';
import { brandOf, fontsOf, lookStyle, paletteOf, stageColours, standardGroups } from './look.mjs';

const theme = (page, fg, accent, more) => ({ page, fg, accent, card: null, muted: null, line: null, ...more });
const LOOK = {
	dir: '',
	source: 'its style sheets',
	light: theme('#f4f1ea', '#1c1f24', '#f4b555'),
	dark: theme('#14171b', '#eceef1', '#f4b555', { card: '#23272e' }),
	radius: '0.5rem',
	font: "'Barlow', system-ui, sans-serif",
	icon: 'data:image/png;base64,iVBORw0K',
	name: 'Crosstown Courier',
};
const ratio = (palette, text, back) => contrast(parseColour(palette[text]), parseColour(palette[back]));

describe('paletteOf', () => {
	it('keeps every text readable on every background, also from a pale accent and an odd card', () => {
		for (const colours of [
			LOOK.light,
			LOOK.dark,
			theme('#ffffff', '#777777', '#ffee00', { card: '#000000', muted: '#eeeeee', line: '#ffffff' }),
			theme('#0000aa', '#ffffff', '#0000ff'),
		]) {
			const palette = paletteOf(colours);

			for (const text of ['fg', 'muted', 'accent']) {
				for (const back of ['page', 'card', 'inset', 'accent-bg']) {
					assert.ok(
						ratio(palette, text, back) >= READABLE,
						`${text} on ${back} of ${JSON.stringify(colours)}`,
					);
				}
			}

			for (const group of TINTED) {
				for (const back of ['page', 'card', 'inset', `${group}-bg`]) {
					assert.ok(ratio(palette, group, back) >= READABLE, `${group} on ${back}`);
				}
			}

			assert.ok(ratio(palette, 'on-accent', 'accent') >= READABLE);
		}
	});

	it('gives up on a background that no text can be read on', () => {
		assert.equal(paletteOf(theme('#757575', '#ffffff', '#ff0000', { card: '#8a8a8a' })), null);
		assert.equal(paletteOf(null), null);
	});
});

describe('lookStyle', () => {
	it('changes nothing without a look', () => {
		assert.equal(lookStyle(null), '');
		assert.equal(lookStyle({ ...LOOK, light: null, dark: null, icon: null }), '');
	});

	it('follows the setting of the reader with two themes, and shows the only one otherwise', () => {
		assert.match(
			lookStyle(LOOK),
			/color-scheme:light dark;--page:light-dark\(#f4f1ea,#14171b\);--card:light-dark\(#\w{6},#23272e\)/,
		);
		assert.match(lookStyle({ ...LOOK, light: null }), /color-scheme:dark;--page:#14171b;/);
	});

	it('takes the corners and the fonts, and keeps diagrams in the font that they are measured for', () => {
		const style = lookStyle(LOOK);

		assert.match(style, /\.card\{border-radius:8px\}/);
		assert.match(style, /body\{font-family:"Barlow",system-ui,sans-serif\}\nsvg\{font-family:system-ui/);
		assert.match(lookStyle({ ...LOOK, radius: '999px' }), /border-radius:20px/);
		assert.doesNotMatch(lookStyle({ ...LOOK, radius: '50%' }), /border-radius/);
	});

	it('lets no text of a project into the styles', () => {
		const evil = '}</style><script>alert(1)</script>';
		const style = lookStyle({
			...LOOK,
			light: theme(evil, '#000', '#00f'),
			radius: `4px${evil}`,
			font: `x${evil}, url(https://a.example)`,
		});

		assert.doesNotMatch(style, /script|url|example/);
		assert.deepEqual(
			pageProblems(`<meta http-equiv="Content-Security-Policy" content="${POLICY}"><style>${style}</style>`),
			[],
		);
	});
});

describe('the groups of a look', () => {
	const groups = Object.fromEntries(
		['light', 'dark'].map((name) => [name, { named: { new: '#00a35c' }, palette: [], syntax: {} }]),
	);

	it('gives a page the colours of its project, and names the groups that have none', () => {
		assert.deepEqual(standardGroups({ ...LOOK, groups }), [
			'made',
			'better',
			'worse',
			'changed',
			'removed',
			'behaviour',
			'attention',
		]);
		assert.notEqual(paletteOf(LOOK.light, groups.light).new, paletteOf(LOOK.light).new);
	});

	it('gives the standard page the colours of a project that sets none for its own page', () => {
		const style = lookStyle({ dir: '', source: null, light: null, dark: null, icon: null, name: null, groups });

		assert.match(style, /--made:light-dark\(/);
		assert.match(style, /--page:light-dark\(#f6f8fa,#010409\)/);
		assert.match(style, /--made:[^\n]*\n@media \(prefers-contrast:more\)/, 'the setting of the reader wins');
	});
});

describe('a look whose warning colour hides every text on it', () => {
	const attention = { named: { attention: '#ea580c' }, palette: [], syntax: {} };
	const groups = { light: attention, dark: attention };

	it('keeps its own page, with the standard warning colour', () => {
		assert.ok(standardGroups({ ...LOOK, groups }).includes('attention'));
		assert.match(lookStyle({ ...LOOK, groups }), /--page:light-dark\(#f4f1ea,#14171b\)/);
	});

	it('gives the standard page its groups', () => {
		assert.match(
			lookStyle({ dir: '', source: null, light: null, dark: null, icon: null, name: null, groups }),
			/--attention:light-dark\(#ffd33d,#ffd33d\)/,
		);
	});
});

describe('fontsOf', () => {
	it('cleans the names that build tools write, and keeps a serif a serif', () => {
		assert.equal(fontsOf('__Inter_d65c78, __Inter_Fallback_d65c78'), '"Inter",system-ui,sans-serif');
		assert.equal(fontsOf('"Merriweather", Georgia, serif'), '"Merriweather","Georgia",serif');
		assert.equal(fontsOf('system-ui, sans-serif'), null);
		assert.equal(fontsOf('var(--font)'), null);
	});
});

describe('brandOf', () => {
	it('leaves out a name that the repository says, and anything that is no embedded image', () => {
		assert.deepEqual(brandOf(LOOK, 'octo/crosstown-courier'), { icon: LOOK.icon, name: null });
		assert.equal(brandOf(LOOK, 'octo/games').name, 'Crosstown Courier');
		assert.deepEqual(brandOf({ ...LOOK, icon: 'https://a.example/x.png"' }, 'o/r').icon, null);
		assert.deepEqual(brandOf(null, 'o/r'), { icon: null, name: null });
	});
});

describe('stageColours', () => {
	it('uses the light theme of two, with text that can be read over the whole background', () => {
		const { background, title, text, sides } = stageColours(LOOK);

		assert.equal(background[0], '#f4f1ea');
		assert.equal(stageColours({ ...LOOK, light: null }).background[0], '#14171b');

		for (const back of background) {
			for (const colour of [title, text, ...sides]) {
				assert.ok(contrast(parseColour(colour), parseColour(back)) >= READABLE);
			}
		}
	});

	it('keeps the standard colours without a look', () => {
		assert.equal(stageColours(null), null);
	});
});
