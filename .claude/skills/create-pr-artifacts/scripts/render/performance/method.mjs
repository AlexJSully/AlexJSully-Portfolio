// Says what each measurement ran, on what data, how often, and how to repeat it.
import { PORT, quote, renderTerms, serveCommands, setUp } from '../page/methods.mjs';
import { renderFold } from '../parts/section.mjs';
import { holdCode } from '../text/code.mjs';
import { escapeHtml, fileUrl, inlineCode, plural, renderSynthetic, scrollable } from '../text/html.mjs';
import { renderLink } from '../text/link.mjs';
import { formatBytes, sayPair } from './figures.mjs';

/** What only a shell understands, so that a command holding it has to go through one: a variable set first, or a character. */
const SHELL_SYNTAX = /^\s*\w+=|[;&|<>$`'"*?()]/;

/** What stands beside each text that says how a measurement was made. */
export const METHOD_LABELS = {
	calls: 'Code that runs',
	input: 'Data',
	perRun: 'One run',
	leavesOut: 'Not covered',
};

/** Style of what each measurement ran. */
export const METHOD_STYLE = `
.method{margin-bottom:16px}
.path{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:26px;margin:0;padding:0;list-style:none}
.path li{position:relative;padding:9px 12px;border:1px solid var(--line);border-radius:8px;background:var(--inset)}
.path strong{display:block;font-size:13px;color:var(--muted)}
.path li+li::before{position:absolute;right:100%;top:50%;width:26px;color:var(--muted);font-size:18px;line-height:0;text-align:center;content:'→'}
@media (max-width:600px){.path{grid-template-columns:minmax(0,1fr)}.path li+li::before{right:auto;left:14px;top:-13px;content:'↓'}}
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
 * @property {boolean} [synthetic] Whether that data is synthetic.
 * @property {string} perRun What one run does.
 * @property {string} leavesOut What of the change it does not measure.
 * @property {string} [control] Why it measures input that the change leaves alone.
 * @property {{ path: string, base: number | null, head: number | null }[]} inputFiles Files of the repository it
 *     reads, with their size in bytes on each commit, or `null` where a commit does not have the file.
 * @property {{ base: string, head: string } | null} output What the command printed on each commit.
 * @property {{ base: number, head: number }} runs Counted runs of each commit.
 */

/** Lists the files a measurement reads, with their measured sizes. */
function renderInputFiles(pr, files) {
	const describe = (bytes) => (bytes === null ? 'absent' : formatBytes(bytes));
	const sizeOf = ({ base, head }) => {
		if (base === head) {
			return describe(head);
		}

		const sizes = [base, head];
		const [before, after] = sizes.includes(null) ? sizes.map(describe) : sayPair(sizes, formatBytes);

		return `${before} before, ${after} after`;
	};
	const items = files.map((file) => {
		const url = fileUrl(pr.repo, file.head === null ? pr.baseSha : pr.headSha, file.path);

		return `<li>${renderLink(pr, url, `<code translate="no">${escapeHtml(file.path)}</code>`)}, ${sizeOf(file)}</li>`;
	});

	return `<ul>${items.join('')}</ul>`;
}

/** Renders what a command printed, once when both commits printed the same. */
function renderOutput({ base, head }, name) {
	const block = (text, side) =>
		`<pre class="block" translate="no"${scrollable(`${name}: printed ${side}`)}>${escapeHtml(text || 'nothing')}</pre>`;
	const parts =
		base === head
			? `<p>Both commits:</p>${block(head, 'on both commits')}`
			: `<p>Before:</p>${block(base, 'before')}<p>After:</p>${block(head, 'after')}`;

	return renderFold('What the first counted run printed', parts);
}

/** Returns the terms of one method, each with its description as HTML. */
function termsOf(pr, { perRun, leavesOut, control, inputFiles, runs }) {
	const sample =
		runs.base === runs.head
			? `${plural(runs.head, 'run')} of each commit`
			: `${plural(runs.base, 'run')} before and ${runs.head} after`;

	return [
		...(control ? [['Why it is here', inlineCode(control)]] : []),
		...(inputFiles.length > 0 ? [['Input files', renderInputFiles(pr, inputFiles)]] : []),
		[METHOD_LABELS.perRun, inlineCode(perRun)],
		['Sample size', `${sample}, after one uncounted run of each`],
		[METHOD_LABELS.leavesOut, inlineCode(leavesOut)],
	];
}

/** Draws the way from the data through the code to what is measured. */
function renderPath({ name, input, calls }, runs) {
	const figures = runs.filter(({ group }) => group === name).map((figure) => figure.name);
	const steps = [
		[METHOD_LABELS.input, input],
		[METHOD_LABELS.calls, calls],
		['Measured', new Intl.ListFormat('en-CA').format(figures)],
	];

	return `<ol class="path">${steps.map(([title, text]) => `<li><strong>${title}</strong>${inlineCode(text)}</li>`).join('')}</ol>`;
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
 * Renders how everything was measured: the way of each measurement from its data to its figures, then, folded, its details,
 * what holds for all of them, and the source that was written for it.
 *
 * @param {import('../page/page.mjs').PullRequest} pr The pull request.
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
	const own = methods.map((method, index) => {
		const { name, output } = method;
		const terms = all[index].filter((term) => !isShared(term));
		const printed = output && (output.base || output.head) ? renderOutput(output, name) : '';
		const more =
			terms.length > 0
				? renderFold('Input, runs, and what is not covered', renderTerms(terms), { isOpen: true })
				: '';

		const mark = method.synthetic
			? renderSynthetic(
					'The input was written for this measurement. The code that ran on it is that of the project.',
				)
			: '';

		return `<div class="method"><h3>${inlineCode(name)}</h3>${mark}${renderPath(method, runs)}${more}${printed}</div>`;
	});
	const sources = added.map(({ path, text }) =>
		renderFold(
			`Source of <code translate="no">${escapeHtml(path)}</code>, written for this measurement and not part of the pull request`,
			`<pre class="block" translate="no"${scrollable(`Source of ${path}`)}>${holdCode({ path }, escapeHtml(text))}</pre>`,
		),
	);
	const everywhere = [...(all[0] ?? []).filter(isShared), ...describeFigures(runs), ...conditions];

	return `${own.join('')}${renderFold('What each figure means, and the conditions of every measurement', renderTerms(everywhere), { isOpen: true })}${sources.join('')}`;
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
 * Returns the commands with which a reader repeats the measurement.
 *
 * @param {import('../page/page.mjs').PullRequest} pr The pull request.
 * @param {import('../../lib/project/detect-app.mjs').App} app How both commits were built and served.
 * @param {Method[]} methods The measurements.
 * @param {{ path: string }[]} added Files added to both commits to measure them.
 * @param {{ built: string | null, served: string | null }} folders Folders inside the application's: the built files
 *     whose size was measured, and the one that was served as plain files.
 * @returns {string[]} Lines for a shell.
 */
export function repeatMeasurement(pr, app, methods, added, { built, served }) {
	const isServed = methods.some(({ kind }) => kind !== 'command');

	return [
		...setUp(
			pr,
			app,
			added.map(({ path }) => path),
		),
		...(built === null
			? []
			: [
					'# The compressed size of each built file.',
					`find ${quote(built || '.')} -type f ! -name '*.map' -exec sh -c 'gzip -9 -c "$1" | wc -c' _ {} \\;`,
				]),
		...(isServed ? serveCommands(app, served) : []),
		'',
		// A comment that several methods share is given once.
		...new Set(methods.flatMap(commandsOf)),
	];
}
