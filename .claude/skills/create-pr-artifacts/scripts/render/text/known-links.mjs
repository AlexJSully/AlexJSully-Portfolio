// Turns what a page names and GitHub has into links: the two commits, the issues that were found, and the files that the
// pull request changes. Each address is built from what the run knows, and any other name stays text.
import { shortSha } from '../../lib/core/text/short-sha.mjs';
import { escapeHtml, fileUrl } from './html.mjs';
import { renderLink } from './link.mjs';

/** Parts of a page that hold no link: other links, controls, drawings, commands to copy, and quoted code. */
const UNLINKED = new Set(['a', 'blockquote', 'button', 'h1', 'label', 'pre', 'summary', 'svg', 'textarea']);

/** Classes of quoted code whose lines are not in one of those. */
const QUOTED = /\bclass="[^"]*\b(?:code|lines|sample)\b/;

/** Tags without an end. */
const VOID = new Set(['br', 'col', 'hr', 'img', 'input', 'meta', 'wbr']);

/** What could be a commit or the number of an issue, as a word of its own. */
const NAMED = /(?<![\w/&#.-])(?:#(\d+)|([\da-f]{7,40}))(?![\w-])/g;

/**
 * Links what a page names.
 *
 * @param {import('../page/page.mjs').PullRequest} pr The pull request.
 * @param {string} html The page.
 * @returns {string} The page with links.
 */
export function linkKnown(pr, html) {
	const { repo, number, baseSha, headSha, files = [], sources = {} } = pr;
	const commits = new Map(
		[baseSha, headSha].flatMap((sha) => [
			[sha, sha],
			[shortSha(sha), sha],
		]),
	);
	const issues = new Set([String(number), ...Object.keys(sources).flatMap((id) => /^gh-(\d+)$/.exec(id)?.[1] ?? [])]);
	const paths = new Map(
		files.map(({ path, status }) => [
			escapeHtml(path),
			fileUrl(repo, status === 'removed' ? baseSha : headSha, path),
		]),
	);
	const commitUrl = (sha) => `https://github.com/${repo}/commit/${commits.get(sha)}`;
	const open = [];

	return html
		.split(/(<!--[\s\S]*?-->|<[^>]*>)/)
		.map((part) => {
			const [, end, name, whole] = /^<(\/?)([a-z][a-z0-9]*)[^>]*?(\/?)>$/i.exec(part) ?? [];

			if (name) {
				const tag = name.toLowerCase();

				if (end) {
					open.length = Math.max(
						0,
						open.findLastIndex((entry) => entry.tag === tag),
					);
				} else if (!whole && !VOID.has(tag)) {
					open.push({
						tag,
						isText: open.at(-1)?.isText !== false && !UNLINKED.has(tag) && !QUOTED.test(part),
					});
				}

				return part;
			}

			if (!part || part.startsWith('<') || open.at(-1)?.isText === false) {
				return part;
			}

			if (open.at(-1)?.tag === 'code') {
				const url = paths.get(part) ?? (commits.has(part) ? commitUrl(part) : null);

				return url ? renderLink(pr, url, part) : part;
			}

			return part.replace(NAMED, (words, issue, sha) => {
				if (issue) {
					return issues.has(issue)
						? renderLink(pr, `https://github.com/${repo}/issues/${issue}`, words)
						: words;
				}

				return commits.has(sha)
					? renderLink(pr, commitUrl(sha), `<code translate="no">${words}</code>`)
					: words;
			});
		})
		.join('');
}
