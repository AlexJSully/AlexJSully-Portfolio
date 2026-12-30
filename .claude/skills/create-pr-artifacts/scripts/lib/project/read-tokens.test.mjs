import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readTokens } from './read-tokens.mjs';

const TOKENS = '--bg:#101418;--text:#eceef1;--accent:#f4b555';

describe('readTokens', () => {
	it('reads the colours, the radius and the font of the whole page in both themes', () => {
		const look = readTokens([
			`/* theme { */ :root { --ground: #14171b; --surface: #23272e; --ink: #eceef1; --ink-muted: rgb(170 175 182); --accent: #f4b555;
				--radius-card: 12px; --font: 'Barlow', system-ui, sans-serif }
			:root[data-theme='light'] { --ground: #f4f1ea; --surface: white; --ink: #1c1f24 }
			.button { --accent: red }`,
		]);

		assert.deepEqual(look, {
			dark: { page: '#14171b', card: '#23272e', fg: '#eceef1', muted: '#aaafb6', accent: '#f4b555', line: null },
			light: { page: '#f4f1ea', card: '#ffffff', fg: '#1c1f24', muted: '#aaafb6', accent: '#f4b555', line: null },
			radius: '12px',
			font: "'Barlow', system-ui, sans-serif",
		});
	});

	it('follows references, a preference of the system, and the three numbers that some systems keep', () => {
		const look = readTokens([
			`@layer base { :root { --background: 0 0% 100%; --foreground: 222 47% 11%; --violet: #6d28d9;
				--primary: var(--violet); --accent: 210 40% 96%; --border: var(--missing, #ddd) } }
			@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) { --background: 222 47% 11%; --foreground: 0 0% 98% } }
			@media (max-width: 600px) { :root { --background: red } }`,
		]);

		assert.equal(look.light.page, '#ffffff');
		assert.equal(look.light.accent, '#6d28d9');
		assert.equal(look.light.line, '#dddddd');
		assert.equal(look.dark.page, '#0f1729');
	});

	it('reads both themes from one property', () => {
		const look = readTokens([
			':root{--color-bg:light-dark(#fff,rgb(1, 4, 9));--color-fg:light-dark(#1f2328,#f0f6fc);--color-brand:#0969da}',
		]);

		assert.deepEqual([look.light.page, look.dark.page], ['#ffffff', '#010409']);
	});

	it('reads past the comments of a line in Sass', () => {
		const look = readTokens([`// The user's theme: { dark\n:root {\n${TOKENS.replaceAll(';', ";// it's {\n")}\n}`]);

		assert.equal(look.dark.accent, '#f4b555');
	});

	it('finds one theme where there is one', () => {
		const look = readTokens([`:root{${TOKENS}}`]);

		assert.equal(look.light, null);
		assert.equal(look.dark.page, '#101418');
	});

	it('uses no theme with a name of its own, such as that of a customer', () => {
		assert.equal(readTokens([`[data-theme='acme']{${TOKENS}}`, `.theme-globex{${TOKENS}}`]), null);
	});

	it('finds nothing where two style sheets disagree, where a colour is missing, or where the text is invisible', () => {
		assert.equal(readTokens([`:root{${TOKENS}}`, `:root{${TOKENS.replace('#101418', '#ffffff')}}`]), null);
		assert.equal(readTokens([':root{--bg:#fff;--text:#111}']), null);
		assert.equal(readTokens([':root{--bg:#fff;--text:#eee;--accent:#00f}']), null);
		assert.equal(readTokens(['body{color:red}', '']), null);
	});
});
