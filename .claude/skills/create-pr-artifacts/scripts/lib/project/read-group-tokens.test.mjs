import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readThemeFiles, sortGroupTokens } from './read-group-tokens.mjs';
import { readGroups } from './read-tokens.mjs';

describe('sortGroupTokens', () => {
	it('sorts colours by what their names say, and keeps the rest as a palette', () => {
		assert.deepEqual(
			sortGroupTokens([
				['--color-success', '#0a7d33'],
				['--success-foreground', '#ffffff'],
				['--mui-palette-error-main', '#c62828'],
				['--bs-info', 'rgb(13 110 253)'],
				['--warning-500', '#ffb300'],
				['--warning-bg', '#fff3cd'],
				['--violet', '#7a28c4'],
				['--grey-500', '#888888'],
				['--syntax-keyword', '#aa0000'],
			]),
			{
				named: { better: '#0a7d33', worse: '#c62828', changed: '#0d6efd', attention: '#ffb300' },
				palette: ['#7a28c4'],
				syntax: { keyword: '#aa0000' },
			},
		);
	});

	it('tells the colours of a diff from those of a state', () => {
		assert.deepEqual(
			sortGroupTokens([
				['--success', '#00c853'],
				['--diff-added', '#0a7d33'],
				['--danger', '#d32f2f'],
				['--diff-removed', '#8b0000'],
			]).named,
			{ better: '#00c853', worse: '#d32f2f', new: '#0a7d33', removed: '#8b0000' },
		);
	});

	it('returns nothing without a colour', () => {
		assert.equal(sortGroupTokens([['--gap', '4px']]), null);
	});
});

describe('readThemeFiles', () => {
	it('reads the colours of a theme as text, alone and as the main step of a scale', () => {
		assert.deepEqual(
			readThemeFiles([
				`export default createTheme({ palette: { success: { light: '#81c784', main: '#2e7d32' }, 'brand': "#663399" /* error: '#f00' */ } })`,
			]),
			[
				['success', '#2e7d32'],
				['brand', '#663399'],
			],
		);
	});
});

describe('readThemeFiles, with comments', () => {
	it('leaves out a colour that is commented out, and none after an address', () => {
		assert.deepEqual(
			readThemeFiles([
				`{ // success: '#00ff00',\n docs: 'https://a.example.com', error: '#c62828',\n// warning: '#ffb300'\n}`,
			]),
			[['error', '#c62828']],
		);
	});
});

describe('readGroups', () => {
	it('reads each theme, follows references, and adds a theme that is written as code', () => {
		const groups = readGroups(
			[
				':root{--green-7:#0a7d33;--success:var(--green-7)}',
				'@media (prefers-color-scheme:dark){:root{--success:#5ee08a}}',
			],
			[`error: { main: '#c62828' }`],
		);

		assert.deepEqual(groups.light.named, { better: '#0a7d33', worse: '#c62828' });
		assert.deepEqual(groups.dark.named, { better: '#5ee08a', worse: '#c62828' });
	});

	it('keeps the colours of a theme when the other one has none', () => {
		const groups = readGroups(['@media (prefers-color-scheme:dark){:root{--success:#5ee08a}}']);

		assert.equal(groups.light, null);
		assert.deepEqual(groups.dark.named, { better: '#5ee08a' });
	});

	it('returns nothing for a project without colours', () => {
		assert.equal(readGroups(['p{color:red}']), null);
	});
});
