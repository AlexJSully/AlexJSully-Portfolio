// Writes the section that ends every page: who made it and how, what ran, which data is synthetic, what was checked, and the
// commands with which a reader repeats it.
import { posix } from 'node:path';
import { renderFold, renderSection } from '../parts/section.mjs';
import { holdCode } from '../text/code.mjs';
import { escapeHtml, inlineCode, plural, scrollable } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';
import { describeOrigin } from './origin.mjs';

/**
 * How the content of one page came to be.
 *
 * @typedef {object} Making
 * @property {string[]} ran What the scripts did, one sentence each, with code in backticks.
 * @property {string} [versions] The programs that did it, with their versions.
 * @property {string[]} [synthetic] Which data of the page is synthetic, one sentence each.
 * @property {string} [details] More about it, as HTML.
 * @property {string[]} [commands] Lines for a shell with which a reader repeats it.
 * @property {string} [compare] What to know before comparing a repeat with this page.
 */

/** The `id` of the section. */
export const METHODS = 'how';

/** Style of the section. */
export const METHODS_STYLE = `
.how{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 16px;margin:0 0 14px}
.how dt{color:var(--muted);font-weight:600}
.how dd{margin:0;overflow-wrap:anywhere}
.how ul{margin:0;padding-left:18px}
.how dd p+p{margin-top:6px}
#${METHODS} h3{margin:16px 0 8px}
.block{margin:6px 0 0;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--inset);white-space:pre;overflow-x:auto}
@media (max-width:600px){.how{grid-template-columns:minmax(0,1fr);gap:2px}.how dd{margin-bottom:8px}}
`;

/**
 * Renders terms with their descriptions, which are HTML.
 *
 * @param {[string, string][]} terms The terms.
 * @returns {string} HTML.
 */
export function renderTerms(terms) {
	return `<dl class="how">${terms.map(([term, html]) => `<dt>${term}</dt><dd>${html}</dd>`).join('')}</dl>`;
}

/** Renders sentences as a list, or a single one as a paragraph. */
function renderSentences(sentences) {
	return sentences.length === 1
		? `<p>${inlineCode(sentences[0])}</p>`
		: `<ul>${sentences.map((sentence) => `<li>${inlineCode(sentence)}</li>`).join('')}</ul>`;
}

/** Quotes a value for a POSIX shell. */
export function quote(value) {
	return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/** Keeps a command that changes folder from moving the commands after it. */
export function inPlace(command) {
	return /\bcd\s/.test(command) ? `(${command})` : command;
}

/**
 * Returns the commands that put both commits beside each other.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @returns {string[]} Lines for a shell.
 */
export function bothCommits(pr) {
	const name = pr.repo.split('/')[1];

	return [
		`git clone https://github.com/${pr.repo}.git`,
		`cd ${name}`,
		`git fetch origin pull/${pr.number}/head`,
		`git worktree add ../${name}-before ${pr.baseSha}`,
		`git worktree add ../${name}-after ${pr.headSha}`,
	];
}

/**
 * Returns the commands that get both commits ready to run, up to the application's folder of the first of them.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {import('../../lib/project/detect-app.mjs').App} app How both commits were built.
 * @param {string[]} [added] Paths of the files that were added to both commits.
 * @returns {string[]} Lines for a shell.
 */
export function setUp(pr, app, added = []) {
	const name = pr.repo.split('/')[1];
	const folder = (side) => posix.join('..', `${name}-${side}`, app.installDir);
	const toApp = posix.relative(app.installDir, app.dir);
	const names = Object.keys(app.env ?? {});

	return [
		...bothCommits(pr),
		'',
		`# Do the rest twice: in ${folder('before')} and in ${folder('after')}.`,
		`cd ${folder('before')}`,
		// The values stay out of a page that is published.
		...(names.length > 0
			? ["# Put your own value in place of each '...'.", ...names.map((variable) => `export ${variable}='...'`)]
			: []),
		...(app.install ? [inPlace(app.install)] : []),
		...(toApp ? [`cd ${toApp}`] : []),
		...added.map((path) => `# Save the source of ${path}, shown above, at that path.`),
		...(app.build ? [inPlace(app.build)] : []),
	];
}

/**
 * Returns how a page was made whose content is from the code of both commits.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {string[]} ran What the scripts did, one sentence each.
 * @returns {Making} How it was made.
 */
export function readBoth(pr, ...ran) {
	return {
		ran,
		versions: pr.versions,
		commands: [
			...bothCommits(pr),
			'',
			'# All that the pull request changes.',
			`git diff ${pr.baseSha} ${pr.headSha}`,
		],
	};
}

/** Port in the commands that repeat what a page shows. */
export const PORT = 8080;

/**
 * Returns the commands that serve one commit.
 *
 * @param {import('../../lib/project/detect-app.mjs').App} app How both commits were served.
 * @param {string | null} served Folder that was served as plain files, or `null` when a command serves the pages.
 * @returns {string[]} Lines for a shell.
 */
export function serveCommands(app, served) {
	return [
		'# Leave this running. If it prints another port, use that one below.',
		`export PORT=${PORT}`,
		app.start
			? app.start.replaceAll('{port}', String(PORT))
			: `python3 -m http.server ${PORT} --directory ${quote(served ?? '.')}`,
	];
}

/**
 * Says what was checked before a page was finished, and by whom.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request, with its `audit` when there was one.
 * @returns {string} Two or more sentences.
 */
export function describeCheck({ audit, headSha }) {
	if (!audit) {
		return 'Nothing yet. This is a draft, whose statements were not compared with their sources.';
	}

	const { by, isFresh, statements, sources } = audit;
	const found =
		sources > 0
			? `Scripts found the words of ${plural(sources, 'source')} for this change in the commits, in the pull request or in documentation. `
			: '';

	const named = by.toLowerCase() === 'unknown' ? 'An AI model that did not give its name' : `The AI model ${by}`;
	const where = isFresh
		? 'in a session that, by its own account, had not seen how the page was written'
		: 'in the session that wrote the page';

	return `${found}${named} compared ${plural(statements, 'statement')} with the code, the words or the recorded run that each one rests on, ${where}. Nothing else was checked, and a statement can still be wrong. All of it is for commit ${headSha}, and a later push needs a new page.`;
}

/** Links the version of Node.js that ran to its release notes. */
const linkVersions = (pr, versions) =>
	escapeHtml(versions).replace(/Node\.js (\d+\.\d+\.\d+)/, (name, version) =>
		renderLink(pr, `https://github.com/nodejs/node/releases/tag/v${version}`, name),
	);

/**
 * Renders the section.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {string} kind What the page is, as `describeOrigin` knows it.
 * @param {Making} making How its content came to be.
 * @param {{ sources: string, thirdParty: string }} slots Where the list of sources and what others made go.
 * @returns {string} HTML.
 */
export function renderMethodsSection(pr, kind, making, { sources, thirdParty }) {
	const { ran, versions, synthetic = [], details = '', commands = [], compare } = making;
	const origin = describeOrigin(pr, kind, {
		link: (text, url) => renderLink(pr, url, text),
		text: escapeHtml,
	});
	const terms = [
		['Made by', `<p>${origin}</p>`],
		['What ran', renderSentences(ran)],
		...(versions ? [['With', `<p>${linkVersions(pr, versions)}</p>`]] : []),
		...(synthetic.length > 0 ? [['Synthetic data', renderSentences(synthetic)]] : []),
		['Checked', `<p>${escapeHtml(describeCheck(pr))}</p>`],
		['Third-party software', thirdParty],
	];
	const repeat =
		commands.length > 0
			? renderFold(
					'Commands to repeat it',
					`${compare ? `<p>${inlineCode(compare)}</p>` : ''}<pre class="block" translate="no"${scrollable('Commands to repeat it')}>${holdCode({ path: 'commands.sh' }, escapeHtml(commands.join('\n')))}</pre>`,
				)
			: '';

	return renderSection(
		'How this was made, and how to repeat it',
		`${renderTerms(terms)}${details}${repeat}${sources}`,
		{ id: METHODS },
	);
}
