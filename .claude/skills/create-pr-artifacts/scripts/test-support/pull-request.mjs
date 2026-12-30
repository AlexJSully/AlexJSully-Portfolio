// A synthetic pull request for tests of the pages.

/** How the application of the pull request is built and served. */
const APP = {
	kind: 'node',
	dir: '',
	installDir: '',
	install: 'npm ci',
	build: 'npm run build',
	start: 'npm start -- --port {port}',
	outputDir: null,
	path: '/',
	env: {},
};

/** A pull request as the pages know it, before anyone checked them. */
export const PULL = {
	repo: 'octo/app',
	number: 7,
	title: 'Add search',
	baseRef: 'main',
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
	madeWith: { model: 'Model 1' },
	app: APP,
	versions: 'headless Chromium 150, Node.js 26',
	files: [],
};

/** How a synthetic page was made. */
export const MAKING = { ran: ['A script read `a.js`.'] };

/** Who checked a synthetic page. */
export const AUDIT = { by: 'Model 1', isFresh: true, statements: 4, sources: 2 };

/** One source of each kind. */
export const SOURCES = {
	retry: {
		kind: 'code',
		name: 'src/retry.ts, line 12',
		url: `https://github.com/octo/app/blob/${'b'.repeat(40)}/src/retry.ts#L12-L12`,
		quote: 'const LIMIT = 3;',
	},
	why: {
		kind: 'author',
		name: 'Description of #7',
		url: 'https://github.com/octo/app/pull/7',
		quote: 'A failed call is tried again.',
		about: 'The author says this.',
	},
	none: { kind: 'nothing', name: 'Search for `retryOnce`', about: 'No file holds `retryOnce`.' },
	run: { kind: 'run', name: 'What the scripts recorded for this page' },
	docs: { kind: 'site', name: 'Example documentation', url: 'https://docs.example.com/retry' },
};

/** Returns what a page shows outside of its dialogs. */
export const mainOf = (html) => html.slice(html.indexOf('<main>'), html.indexOf('</main>'));

/** Returns the text that a reader sees there, in one line. */
export const textOf = (html) =>
	mainOf(html)
		.replace(/<[^>]*>/g, '')
		.replace(/\s+/g, ' ')
		.replaceAll('&#39;', "'")
		.replaceAll('&quot;', '"')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&');
