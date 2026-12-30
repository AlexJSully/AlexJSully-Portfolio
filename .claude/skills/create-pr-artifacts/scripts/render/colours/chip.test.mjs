import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { CHIP_STYLE, GROUPS, renderChip } from './chip.mjs';

/** The folder of all renderers. */
const RENDER = join(import.meta.dirname, '..');

/** Returns the renderers, each with its text. */
const renderers = () =>
	readdirSync(RENDER, { recursive: true })
		.filter((file) => file.endsWith('.mjs') && !file.endsWith('.test.mjs') && file !== join('colours', 'chip.mjs'))
		.map((file) => [file, readFileSync(join(RENDER, file), 'utf8')]);

describe('renderChip', () => {
	it('names the group, and gives it a sign that a screen reader does not read', () => {
		assert.equal(
			renderChip('new', 'Added'),
			'<span class="chip chip--new"><span class="sign" aria-hidden="true">+</span>Added</span>',
		);
		assert.match(renderChip('better', '2% less', '▼'), />▼<\/span>2% less/);
		assert.equal(renderChip('fact', '3 calls'), '<span class="chip chip--fact">3 calls</span>');
	});

	it('gives every group a sign or a style of its own', () => {
		const signs = GROUPS.map((group) => renderChip(group, '').replace(`chip--${group}`, ''));

		assert.equal(new Set(signs).size, GROUPS.length);
		GROUPS.forEach((group) => assert.ok(CHIP_STYLE.includes(`.chip--${group}{`), group));
	});

	it('refuses a group that does not exist', () => {
		assert.throws(() => renderChip('green', 'x'), /no group of tags called green/);
	});

	it('is the only place that makes a tag', () => {
		for (const [file, text] of renderers()) {
			assert.doesNotMatch(text, /class="(?:[^"]* )?chip[ "$]/, file);
		}
	});

	it('leaves no colour with a name that says how it looks', () => {
		for (const [file, text] of renderers()) {
			assert.doesNotMatch(text, /(?:var\(|[{;`\n])--(?:green|amber|red|before)\b/, file);
		}
	});
});
