// Finds the coloured words of code with `highlight.js`. `colour-code.mjs` starts it as a process of its own, which can
// read this file, its input and the installed packages, and nothing else.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/** The kind of word that each scope of `highlight.js` is shown as. A scope that is not here looks as what is around it. */
const KINDS = Object.fromEntries(
	Object.entries({
		keyword: ['keyword', 'selector-tag', 'name'],
		string: ['string', 'regexp', 'char', 'link'],
		number: ['number', 'literal', 'symbol', 'bullet'],
		comment: ['comment', 'quote', 'doctag'],
		title: ['title', 'section', 'type', 'built_in', 'selector-class', 'selector-id'],
		attribute: ['attr', 'attribute', 'property', 'variable', 'template-variable'],
		meta: ['meta', 'selector-attr', 'selector-pseudo'],
	}).flatMap(([kind, scopes]) => scopes.map((scope) => [`hljs-${scope}`, kind])),
);

/** Code inside of a string, which is coloured as code again. */
const CODE_IN_STRING = 'hljs-subst';

/** The languages of file names and endings that `highlight.js` does not know as such. */
const LANGUAGES = {
	dockerfile: 'dockerfile',
	makefile: 'makefile',
	gemfile: 'ruby',
	rakefile: 'ruby',
	'.vue': 'xml',
	'.svelte': 'xml',
	'.jsonc': 'json',
	'.mdx': 'markdown',
};

/** Returns the language that the name of a file tells, or none. */
function languageOf(path, library) {
	const name = path.split('/').at(-1).toLowerCase();
	const ending = /\.[^.]+$/.exec(name)?.[0];
	const known = LANGUAGES[name] ?? LANGUAGES[ending];

	return known ?? (ending && library.getLanguage(ending.slice(1)) ? ending.slice(1) : null);
}

/** Returns where each coloured word of highlighted HTML starts and ends in its text. */
function wordsOf(html) {
	const around = [null];
	const words = [];
	let place = 0;

	for (const part of html.split(/(<[^>]*>)/)) {
		if (part === '</span>') {
			around.pop();
		} else if (part.startsWith('<')) {
			const scope = /class="([\w-]+)/.exec(part)[1];

			around.push(scope === CODE_IN_STRING ? null : (KINDS[scope] ?? around.at(-1)));
		} else if (part) {
			const end = place + part.replace(/&(?:amp|lt|gt|quot|#x27);/g, '.').length;
			const kind = around.at(-1);

			if (kind && words.at(-1)?.[2] === kind && words.at(-1)[1] === place) {
				words.at(-1)[1] = end;
			} else if (kind) {
				words.push([place, end, kind]);
			}

			place = end;
		}
	}

	return words;
}

const [manifest, input] = process.argv.slice(2);
const library = createRequire(manifest)('highlight.js');

for (const { path, text } of JSON.parse(readFileSync(input, 'utf8'))) {
	const language = languageOf(path, library);
	const words = language ? wordsOf(library.highlight(text, { language, ignoreIllegals: true }).value) : [];

	// `process.stdout` would lose what still waits there when the next file ends the process.
	writeFileSync(1, `${JSON.stringify(words)}\n`);
}
