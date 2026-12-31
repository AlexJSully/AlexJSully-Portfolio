// Writes the Markdown of the demo. GitHub plays an attached video only in a Markdown artifact.
import { redact } from '../lib/core/text/guard.mjs';
import { shortSha } from '../lib/core/text/short-sha.mjs';
import { allTerms, patternOf, termLine } from './glossary/glossary.mjs';
import { SKILL_SOURCES } from './glossary/skill-terms.mjs';
import { describeCheck, quote, serveCommands, setUp } from './page/methods.mjs';
import { describeOrigin, explainKind } from './page/origin.mjs';
import { countSources } from './page/sources.mjs';
import { describeThirdParty, nameThirdParty, splitThirdParty } from './page/third-party.mjs';
import { escapeHtml, plural } from './text/html.mjs';
import { createCitations, escapeMarkdown, fence, fold } from './text/markdown.mjs';

/** A command that is too long to read inside a sentence, before the code that it exits with. */
const LONG_COMMAND = /(`+) ?((?:(?!\1).){61,}?) ?\1(?= exits with code)/s;

/** Writes a step of a numbered list. A long command stands in a block of its own under the sentence. */
function writeStep(step, index) {
	const mark = `${index + 1}. `;
	const [, , command] = LONG_COMMAND.exec(step) ?? [];

	if (!command) {
		return `${mark}${escapeMarkdown(step)}`;
	}

	const block = fence(command, 'sh').replace(/^/gm, ' '.repeat(mark.length));

	return `${mark}${escapeMarkdown(step.replace(LONG_COMMAND, 'this command'))}\n\n${block}`;
}

/**
 * Renders the demo's text. The video stands in a paragraph of its own, which is the form that
 * `gh pr-artifact` turns into a player.
 *
 * @param {import('./page/page.mjs').PullRequest & { app: import('../lib/project/detect-app.mjs').App }} pr The pull request.
 * @param {object} demo
 * @param {string} demo.title What the video shows.
 * @param {string} demo.summary What to notice in it.
 * @param {boolean} demo.compared Whether it shows both commits side by side.
 * @param {string[]} demo.steps What happens in it, in order.
 * @param {string} [demo.synthetic] Which data in the video is synthetic.
 * @param {{ path: string, text: string }[]} [demo.files] Files that only the demo needed.
 * @param {string[]} [demo.prepare] Commands that ran before the video.
 * @param {Record<string, string>} [demo.env] Variables that were set for the demo.
 * @param {string} [demo.start] What served the demo's pages, when that is not what serves the application.
 * @param {boolean} [demo.hasPages] Whether it shows pages of the application.
 * @param {string[]} demo.notes How it was made and what it leaves out.
 * @param {string} demo.video File name of the video, beside the Markdown.
 * @returns {string} Markdown.
 */
export function renderDemo(pr, { title, summary, compared, steps, notes, synthetic, video, ...made }) {
	const { cite, cited, list: listSources } = createCitations(pr, { ...SKILL_SOURCES, ...pr.sources });
	const list = (items, mark) => items.map((item, index) => `${mark(index)} ${item}`).join('\n');
	const count = (index) => `${index + 1}.`;
	const body = [
		`# ${escapeMarkdown(title)}`,
		...(pr.audit ? [] : ['**Draft, not checked yet.**']),
		cite(summary),
		compared
			? `Before (\`${shortSha(pr.baseSha)}\`) is on the left, and after (\`${shortSha(pr.headSha)}\`) is on the right.`
			: `Recorded with this pull request applied, at commit \`${shortSha(pr.headSha)}\`.`,
		...(synthetic ? [`**Synthetic data:** ${cite(/[.\]]$/.test(synthetic) ? synthetic : `${synthetic}.`)}`] : []),
		`![](./${video})`,
		...(steps.length > 0 ? ['## What happens', steps.map(writeStep).join('\n')] : []),
	];
	const terms = renderTerms(pr, [title, summary, ...steps, ...notes], cite);
	const origin = describeOrigin(pr, 'Demo', { link: (text, url) => `[${text}](${url})`, text: escapeMarkdown });
	const { reads, why } = explainKind('Demo', pr.chosen);
	const notesList = list(notes.map(cite), () => '-');
	const { used, others } = splitThirdParty(pr, '', 'Demo');
	const software = [...used, ...others].map(
		(each) =>
			`[${escapeMarkdown(nameThirdParty(each))}](${each.url}), ${used.includes(each) ? 'used' : 'not used'} for this demo. ${escapeMarkdown(describeThirdParty(each))}`,
	);
	const sources = listSources();

	return [
		...body,
		...terms,
		'## How this was made, and how to repeat it',
		`${reads}${why ? ` **Why this one:** ${cite(why)}` : ''}`,
		origin,
		notesList,
		...(pr.versions ? [`With ${escapeMarkdown(pr.versions)}.`] : []),
		escapeMarkdown(describeCheck(pr)),
		fold(
			`Third-party software: ${[...used, ...others].map(nameThirdParty).join('; ')}`,
			list(software, () => '-'),
		),
		'### Repeat it yourself',
		...renderRepeat(pr, made),
		...(sources.length > 0 ? [`### ${countSources(cited(), pr.sources)}`, list(sources, count)] : []),
		'',
	].join('\n\n');
}

/** Explains the terms that the text uses, folded, each with its parts, and with the steps of its drawing. */
function renderTerms({ terms }, texts, cite) {
	const text = escapeHtml(texts.join('\n').replace(/`[^`]*`/g, ''));
	const used = allTerms(terms).filter((term) => patternOf(term).test(text));
	const entries = used.map(({ simple, technical, example, diagram, ...term }) =>
		[
			`${termLine(term)}${cite(simple)}`,
			...(diagram
				? [
						`- How it works, as an idea and not in this project:\n${diagram.steps.map(({ text }, index) => `    ${index + 1}. ${cite(text)}`).join('\n')}`,
					]
				: []),
			`- Technical definition: ${cite(technical)}`,
			...(example ? [`- Example: ${cite(example)}`] : []),
		].join('\n'),
	);

	return used.length > 0 ? [fold(`Glossary: ${plural(used.length, 'term')} explained`, entries.join('\n\n'))] : [];
}

/** Shows the files that the demo needed off camera, and the commands with which a reader gets as far as its first scene. */
function renderRepeat(pr, { files = [], prepare = [], env = {}, start, hasPages }) {
	const show = (text) => redact(text).text;
	const commands = [
		...setUp(
			pr,
			pr.app,
			files.map(({ path }) => path),
		),
		...Object.entries(env).map(([name, value]) => `export ${name}=${quote(show(value))}`),
		...(prepare.length > 0 ? ['# Off camera, before the first scene.', ...prepare.map(show)] : []),
		...(hasPages ? serveCommands(start ? { ...pr.app, start: show(start) } : pr.app, pr.served ?? null) : []),
		'# Then do what the list above says.',
	];

	return [
		...(files.length > 0
			? [
					'These files got the demo ready, or are synthetic input. They are not part of this pull request.',
					...files.map(({ path, text }) => fold(path, fence(text))),
				]
			: []),
		fold('Show the commands', fence(commands.join('\n'), 'sh')),
	];
}
