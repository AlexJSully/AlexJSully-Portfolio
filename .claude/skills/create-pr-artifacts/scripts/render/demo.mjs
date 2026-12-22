// Writes the Markdown of the demo. GitHub plays an attached video only in a Markdown artifact.
import { describeOrigin } from './origin.mjs';
import { shortSha } from './page.mjs';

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
 * @param {string[]} demo.notes How it was made and what it leaves out.
 * @param {string} demo.video File name of the video, beside the Markdown.
 * @returns {string} Markdown.
 */
export function renderDemo(pr, { title, summary, compared, steps, notes, video }) {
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
		list(notes, () => '-'),
		'---',
		...origin.map((text) => `<sub>${text}</sub>`),
		'',
	].join('\n\n');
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
