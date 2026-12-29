// Writes the Markdown of the demo. GitHub plays an attached video only in a Markdown artifact.
import { code } from '../lib/core/code-span.mjs';
import { redact } from '../lib/core/guard.mjs';
import { shortSha } from '../lib/core/short-sha.mjs';
import { describeOrigin } from './origin.mjs';
import { escapeHtml } from './page.mjs';

/**
 * Renders the demo's text. The video stands in a paragraph of its own, which is the form that
 * `gh pr-artifact` turns into a player.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request.
 * @param {object} demo
 * @param {string} demo.title What the video shows.
 * @param {string} demo.summary What to notice in it.
 * @param {boolean} demo.compared Whether it shows both commits side by side.
 * @param {string[]} demo.steps What happens in it, in order.
 * @param {string} [demo.madeUp] Which data in the video is made up.
 * @param {{ path: string, text: string }[]} [demo.files] Files that only the demo needed.
 * @param {string[]} [demo.prepare] Commands that ran before the video.
 * @param {Record<string, string>} [demo.env] Variables that were set for the demo.
 * @param {string} [demo.start] What served the demo's pages, when that is not what serves the application.
 * @param {string[]} demo.notes How it was made and what it leaves out.
 * @param {string} demo.video File name of the video, beside the Markdown.
 * @returns {string} Markdown.
 */
export function renderDemo(pr, { title, summary, compared, steps, notes, madeUp, video, ...made }) {
	const list = (items, mark) => items.map((item, index) => `${mark(index)} ${escapeMarkdown(item)}`).join('\n');

	const origin = describeOrigin(pr, 'Demo', { link: (text, url) => `[${text}](${url})`, text: escapeMarkdown });

	return [
		`# ${escapeMarkdown(title)}`,
		escapeMarkdown(summary),
		compared
			? `Before (\`${shortSha(pr.baseSha)}\`) is on the left, and after (\`${shortSha(pr.headSha)}\`) is on the right.`
			: `Recorded with this pull request applied, at commit \`${shortSha(pr.headSha)}\`.`,
		`![](./${video})`,
		...(steps.length > 0 ? ['## What happens', list(steps, (index) => `${index + 1}.`)] : []),
		'## How it was recorded',
		list([...(madeUp ? [`${madeUp.replace(/\.$/, '')}.`] : []), ...notes], () => '-'),
		...renderRepeat(made, list),
		'---',
		...origin.map((text) => `<sub>${text}</sub>`),
		'',
	].join('\n\n');
}

/** Says what the demo needed off camera, so that a reader can do the same. Returns nothing when it needed nothing. */
function renderRepeat({ files = [], prepare = [], env = {}, start }, list) {
	const show = (text) => code(redact(text).text);
	const needs = [
		...Object.entries(env).map(([name, value]) => `Set ${show(`${name}=${value}`)}.`),
		...prepare.map((command) => `Run ${show(command)} before the first scene.`),
		...(start ? [`Serve the pages with ${show(start)}.`] : []),
	];

	if (needs.length + files.length === 0) {
		return [];
	}

	return [
		'## To repeat this demo',
		'What follows got the demo ready off camera, or stood in for real input. It is not part of this pull request.',
		...(needs.length > 0 ? [list(needs, () => '-')] : []),
		...files.map(renderFile),
	];
}

/** Shows a file under its name, closed. The fence is longer than any run of backticks in the file, so nothing ends it early. */
function renderFile({ path, text }) {
	const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
	const fence = '`'.repeat(longest + 1);

	return `<details><summary>${escapeHtml(path)}</summary>\n\n${fence}\n${text.trimEnd()}\n${fence}\n\n</details>`;
}

/** Text between two single backticks, a web address, or a name that GitHub would notify. */
const SHOWN_AS_CODE = /((?<!`)`[^`]+`(?!`)|(?:https?:\/\/|www\.)[^\s`]+|(?<![\w`])@[\w/-]+)/i;

/**
 * Puts text on one line and escapes the characters that Markdown or HTML would read as markup. Code stays code, and
 * an address or an `@name` becomes code, so that GitHub neither links to it nor notifies anyone.
 */
function escapeMarkdown(text) {
	return text
		.replace(/\s+/g, ' ')
		.split(SHOWN_AS_CODE)
		.map((part, index) => {
			if (index % 2 === 0) {
				return part.replace(/[\\`*_~[\]<>#|]/g, '\\$&');
			}

			return part.startsWith('`') ? part : `\`${part}\``;
		})
		.join('');
}
