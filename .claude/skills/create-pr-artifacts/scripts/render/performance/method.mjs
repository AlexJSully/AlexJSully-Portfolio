// Says what each measurement ran, on what data, how often, and how to repeat it.
import { posix } from 'node:path';
import { escapeHtml, fileUrl, inlineCode, plural } from '../page.mjs';
import { formatBytes } from './figures.mjs';

/** What only a shell understands, so that a command holding it has to go through one: a variable set first, or a character. */
const SHELL_SYNTAX = /^\s*\w+=|[;&|<>$`'"*?()]/;

/** Port in the commands that repeat a measurement. */
const PORT = 8080;

/** Styles of the methods and of the commands that repeat them. */
export const METHOD_STYLE = `
.how{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 14px;margin:0}
.how dt{color:var(--muted)}.how dd{margin:0}
.method{margin-bottom:16px}
#how h3{margin-bottom:6px}
.method details,.source{margin-top:8px}
.how ul{margin:0;padding-left:18px}
.block{margin:6px 0 0;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--inset);white-space:pre;overflow-x:auto}
@media (max-width:600px){.how{grid-template-columns:1fr}}
`;

/**
 * How one page, command, or request was measured.
 *
 * @typedef {object} Method
 * @property {'page' | 'command' | 'request'} kind What was measured.
 * @property {string} name Its label.
 * @property {string} target The page's path, the command line, or the request's path.
 * @property {string} calls The code it runs.
 * @property {string} input The data that code works on.
 * @property {string} perRun What one run does.
 * @property {string} leavesOut What of the change it does not measure.
 * @property {string} [control] Why it measures input that the change leaves alone.
 * @property {{ path: string, base: number | null, head: number | null }[]} inputFiles Files of the repository it
 *     reads, with their size in bytes on each commit, or `null` where a commit does not have the file.
 * @property {{ base: string, head: string } | null} output What the command printed on each commit.
 * @property {{ base: number, head: number }} runs Counted runs of each commit.
 */

/** Renders terms with their descriptions, which are HTML. */
function renderTerms(terms) {
	return `<dl class="how">${terms.map(([term, text]) => `<dt>${term}</dt><dd>${text}</dd>`).join('')}</dl>`;
}

/** Lists the files a measurement reads, with their measured sizes. */
function renderInputFiles(pr, files) {
	const describe = (bytes) => (bytes === null ? 'absent' : formatBytes(bytes));
	const sizeOf = ({ base, head }) =>
		base === head ? describe(head) : `${describe(base)} before, ${describe(head)} after`;
	const items = files.map((file) => {
		const url = fileUrl(pr.repo, file.head === null ? pr.baseSha : pr.headSha, file.path);

		return `<li><a href="${url}"><code>${escapeHtml(file.path)}</code></a>, ${sizeOf(file)}</li>`;
	});

	return `<ul>${items.join('')}</ul>`;
}

/** Renders what a command printed, once when both commits printed the same. */
function renderOutput({ base, head }) {
	const block = (text) => `<pre class="block">${escapeHtml(text || 'nothing')}</pre>`;
	const parts =
		base === head
			? `<p>Both commits:</p>${block(head)}`
			: `<p>Before:</p>${block(base)}<p>After:</p>${block(head)}`;

	return `<details><summary>What the first counted run printed</summary>${parts}</details>`;
}

/** Returns the terms of one method, each with its description as HTML. */
function termsOf(pr, { calls, input, perRun, leavesOut, control, inputFiles, runs }) {
	const sample =
		runs.base === runs.head
			? `${plural(runs.head, 'run')} of each commit`
			: `${plural(runs.base, 'run')} before and ${runs.head} after`;

	return [
		...(control ? [['Why it is here', inlineCode(control)]] : []),
		['Code it runs', inlineCode(calls)],
		['Data', inlineCode(input)],
		...(inputFiles.length > 0 ? [['Input files', renderInputFiles(pr, inputFiles)]] : []),
		['One run', inlineCode(perRun)],
		['Sample size', `${sample}, after one uncounted run of each`],
		['Not covered', inlineCode(leavesOut)],
	];
}

/** Says what each figure is, naming together those that are described alike. */
function describeFigures(runs) {
	const items = Object.entries(Object.groupBy(runs, ({ about }) => about)).map(([about, figures]) => {
		const names = new Set(figures.map(({ name }) => inlineCode(name)));

		return `<li>${[...names].join(', ')}: ${inlineCode(about)}</li>`;
	});

	return items.length > 0 ? [['Figures', `<ul>${items.join('')}</ul>`]] : [];
}

/**
 * Renders how everything was measured: what holds for all of it once, what each measurement ran, and the source
 * that was written for it.
 *
 * @param {import('../page.mjs').PullRequest} pr The pull request.
 * @param {Method[]} methods The measurements.
 * @param {{ path: string, text: string }[]} added Files added to both commits to measure them.
 * @param {import('../../lib/measure/series.mjs').Series[]} runs The figures that were measured repeatedly.
 * @param {[string, string][]} conditions Terms that hold for the whole page, with descriptions as HTML.
 * @returns {string} HTML.
 */
export function renderMethods(pr, methods, added, runs, conditions) {
	const all = methods.map((method) => termsOf(pr, method));
	const isShared = ([term, text]) =>
		all.length > 1 && all.every((terms) => terms.some(([name, other]) => name === term && other === text));
	const own = methods.map(({ name, output }, index) => {
		const terms = all[index].filter((term) => !isShared(term));
		const printed = output && (output.base || output.head) ? renderOutput(output) : '';

		return terms.length > 0 || printed
			? `<div class="method"><h3>${inlineCode(name)}</h3>${renderTerms(terms)}${printed}</div>`
			: '';
	});
	const sources = added.map(
		({ path, text }) =>
			`<details class="source"><summary>Source of <code>${escapeHtml(path)}</code>, written for this measurement and not part of the pull request</summary><pre class="block">${escapeHtml(text)}</pre></details>`,
	);
	const everywhere = [...(all[0] ?? []).filter(isShared), ...describeFigures(runs), ...conditions];

	return `<section class="card" id="how"><h2>How it was measured</h2>${own.join('')}${own.some(Boolean) ? '<h3>For every measurement</h3>' : ''}${renderTerms(everywhere)}${sources.join('')}</section>`;
}

/** Quotes a value for a POSIX shell. */
function quote(value) {
	return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/** Keeps a command that changes folder from moving the commands after it. */
function inPlace(command) {
	return /\bcd\s/.test(command) ? `(${command})` : command;
}

/** Returns the lines that set environment variables, with a placeholder for each value because the page is published. */
function exportsOf(env) {
	const names = Object.keys(env);

	return names.length > 0
		? ["# Put your own value in place of each '...'.", ...names.map((name) => `export ${name}='...'`)]
		: [];
}

/** Returns the commands that repeat one method. */
function commandsOf({ kind, target, runs }) {
	const rounds = Array.from({ length: runs.head + 1 }, (_, index) => index + 1).join(' ');

	if (kind === 'command') {
		const command = SHELL_SYNTAX.test(target) ? `sh -c ${quote(target)}` : target;

		return [
			'# Leave out the first run. On Linux, use -v in place of -l.',
			`for run in ${rounds}; do /usr/bin/time -l ${command}; done`,
		];
	}

	const address = `http://localhost:${PORT}${target}`;

	return kind === 'request'
		? [
				'# In a second terminal. Leave out the first run.',
				`for run in ${rounds}; do curl -s -o /dev/null -w '%{time_total}\\n' ${quote(address)}; done`,
			]
		: [`# Open ${address} in Chrome, and record a page load in the Performance panel of its developer tools.`];
}

/**
 * Renders the commands with which a reader repeats the measurement.
 *
 * @param {import('../page.mjs').PullRequest} pr The pull request.
 * @param {import('../../lib/project/detect-app.mjs').App} app How both commits were built and served.
 * @param {Method[]} methods The measurements.
 * @param {{ path: string }[]} added Files added to both commits to measure them.
 * @param {{ built: string | null, served: string | null }} folders Folders inside the application's: the built files
 *     whose size was measured, and the one that was served as plain files.
 * @returns {string} HTML.
 */
export function renderRepeat(pr, app, methods, added, { built, served }) {
	const name = pr.repo.split('/')[1];
	const folder = (side) => posix.join('..', `${name}-${side}`, app.installDir);
	const toApp = posix.relative(app.installDir, app.dir);
	const isServed = methods.some(({ kind }) => kind !== 'command');
	const serve = app.start
		? app.start.replaceAll('{port}', String(PORT))
		: `python3 -m http.server ${PORT} --directory ${quote(served ?? '.')}`;
	const lines = [
		`git clone https://github.com/${pr.repo}.git`,
		`cd ${name}`,
		`git fetch origin pull/${pr.number}/head`,
		`git worktree add ../${name}-before ${pr.baseSha}`,
		`git worktree add ../${name}-after ${pr.headSha}`,
		'',
		`# Do the rest twice: in ${folder('before')} and in ${folder('after')}.`,
		`cd ${folder('before')}`,
		...exportsOf(app.env ?? {}),
		...(app.install ? [inPlace(app.install)] : []),
		...(toApp ? [`cd ${toApp}`] : []),
		...added.map(({ path }) => `# Save the source of ${path}, shown above, at that path.`),
		...(app.build ? [inPlace(app.build)] : []),
		...(built === null
			? []
			: [
					'# The compressed size of each built file.',
					`find ${quote(built || '.')} -type f ! -name '*.map' -exec sh -c 'gzip -9 -c "$1" | wc -c' _ {} \\;`,
				]),
		...(isServed
			? ['# Leave this running. If it prints another port, use that one below.', `export PORT=${PORT}`, serve]
			: []),
		'',
		// A comment that several methods share is given once.
		...new Set(methods.flatMap(commandsOf)),
	];

	return `<section class="card"><h2>Repeat it yourself</h2><p>Your times differ with your computer, so compare before with after, not with the figures here.</p><details><summary>Show the commands</summary><pre class="block" tabindex="0" role="region" aria-label="Commands to repeat the measurement">${escapeHtml(lines.join('\n'))}</pre></details></section>`;
}
