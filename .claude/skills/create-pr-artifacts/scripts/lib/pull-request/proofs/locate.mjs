// Finds what a source of the data quotes, so that a page names a place that a script saw and never one that a model gave.
import { fileUrl, plural } from '../../../render/text/html.mjs';
import { privateValueProblems, redact, redactFile } from '../../core/text/guard.mjs';
import { addressesAbove, ownerOf } from '../../project/docs-hosts.mjs';
import { findWords } from '../../project/docs.mjs';
import { isInside } from '../forms/checker.mjs';
import { QUOTE, kindOfSource } from '../forms/sources.mjs';

/** The most characters of a line that a page shows whole, and the lines around a quote that prove it. */
const MAX_LINE = 300;
const AROUND = 3;

/** The characters around the words of a person or of documentation that prove them. */
const AROUND_WORDS = 400;

/** What the marks of {@link markWords} mean. */
const BETWEEN_MARKS = 'The quoted words stand between >> and <<';

/** The names of the commits. */
const COMMITS = { base: 'before the change', head: 'after the change' };

/** What a search leaves out. */
const NOT_SEARCHED =
	'Folders with installed, built or hidden files, other than `.github`, are not searched, and neither are binary files and submodules.';

/**
 * A source that was found, with the text that proves it.
 *
 * @typedef {object} Located
 * @property {import('../../../render/page/sources.mjs').Source} source What the page shows.
 * @property {{ name: string, text: string }} evidence What an auditor compares the statement with.
 * @property {string} holds The text in which the names of a statement are looked for.
 */

/**
 * What a search for sources knows about the pull request.
 *
 * @typedef {object} Places
 * @property {Record<string, any>} pull The run.
 * @property {import('../../project/commits.mjs').Commits} commits The two commits.
 * @property {ReturnType<typeof import('../../project/docs.mjs').openDocs>} docs Reads a page of documentation.
 */

/** Returns text with every run of spaces as one. */
const plain = (text) => text.trim().replace(/\s+/g, ' ');

/** Returns the number of the first line of every place in a file that holds the quoted lines. */
function placesOf(rows, quoted) {
	const last = quoted.length - 1;
	const holds = (row, index) => {
		const line = plain(row ?? '');
		const words = quoted[index];

		if (last === 0) {
			return line.includes(words);
		}

		if (index === 0) {
			return line.endsWith(words);
		}

		return index === last ? line.startsWith(words) : line === words;
	};

	return rows.flatMap((_, start) =>
		quoted.every((_words, index) => holds(rows[start + index], index)) ? [start + 1] : [],
	);
}

/**
 * Returns numbered lines of a file, with a sign at those that are meant.
 *
 * @param {string} content The whole file.
 * @param {[number, number]} lines First and last line that are meant.
 * @param {number} [around] How many lines before and after them are shown as well.
 * @returns {string} The lines.
 */
export function numberedLines(content, [first, last], around = AROUND) {
	const rows = redactFile(content).split('\n');
	const start = Math.max(1, first - around);

	return rows
		.slice(start - 1, last + around)
		.map((row, index) => {
			const number = start + index;

			return `${number >= first && number <= last ? '>' : ' '} ${number}: ${row.trimEnd().slice(0, MAX_LINE)}`;
		})
		.join('\n');
}

/**
 * Cuts text after some lines, and says so.
 *
 * @param {string} text The text.
 * @param {number} most The most lines to keep.
 * @returns {string} The text.
 */
export function cut(text, most) {
	const rows = text.split('\n');

	return rows.length > most
		? [...rows.slice(0, most), `(${plural(rows.length - most, 'more line')})`].join('\n')
		: text;
}

/** Returns a text around the place of some words, which stand between `>>` and `<<`. */
function markWords(text, { start, end }) {
	// A private value that is cut in two would no longer be found.
	const before = redact(text.slice(0, start)).text.slice(-AROUND_WORDS);
	const after = redact(text.slice(end)).text.slice(0, AROUND_WORDS);

	return redact(`${before}>>${text.slice(start, end)}<<${after}`).text;
}

/** Returns lines without the spaces that all of them start with. */
function dedent(rows) {
	const indents = rows.filter((row) => row.trim()).map((row) => /^\s*/.exec(row)[0].length);
	const least = Math.min(...indents);

	return rows.map((row) => row.slice(least).trimEnd()).join('\n');
}

/** Finds quoted lines in a file of a commit. */
async function locateCode({ file, side = 'head', quote }, { pull, commits }) {
	const content = isInside(file) ? await commits.getFile(side, file) : null;

	if (content === null) {
		return `names ${file}, which is not in the ${side} commit`;
	}

	const quoted = quote.trim().split(/\r?\n/).map(plain);

	if (quoted.length > QUOTE.lines) {
		return `quotes ${quoted.length} lines, and up to ${QUOTE.lines} are allowed`;
	}

	const places = placesOf(content.split('\n'), quoted);

	if (places.length === 0) {
		const other = side === 'head' ? 'base' : 'head';
		const there = await commits.getFile(other, file);
		const isThere = there !== null && placesOf(there.split('\n'), quoted).length > 0;

		return `quotes words that ${file} does not hold in the ${side} commit${isThere ? `; the ${other} commit has them, so set "side":"${other}" if you mean that one` : '; copy them exactly'}`;
	}

	if (places.length > 1) {
		return `quotes words that stand at lines ${places.slice(0, 5).join(', ')} of ${file}; quote more, so that only one place is meant`;
	}

	const first = places[0];
	const last = first + quoted.length - 1;
	const linesOf = (text) => text.split('\n').slice(first - 1, last);
	const rows = linesOf(redactFile(content));
	const isCut = rows.some((row) => row.length > MAX_LINE);

	// Only the quoted words of such a line are shown, so half a number would read as another one.
	if (isCut && !findWords(linesOf(content).join('\n'), quote)) {
		return `quotes words that cut a word or a number of ${file} in line ${first}; quote it whole`;
	}

	const name = `${file}, ${first === last ? `line ${first}` : `lines ${first} to ${last}`}`;
	const about = COMMITS[side];
	const words = isCut ? redact(quoted.join('\n')).text : null;
	const shown = numberedLines(content, [first, last]);

	return {
		source: {
			kind: 'code',
			name,
			url: fileUrl(pull.repo, pull[`${side}Sha`], file, [first, last]),
			quote: words ?? dedent(rows),
			about: `${about.charAt(0).toUpperCase()}${about.slice(1)}.`,
			place: { path: file, side, line: first },
		},
		evidence: {
			name: `${name}, ${about}`,
			text: words === null ? shown : `${shown}\nLong lines are cut above. The quoted words:\n${words}`,
		},
		holds: content,
	};
}

/** Lists the texts that people wrote about a pull request, each with its name and address. */
function writingsOf({ repo, number, title, body, commits, issues }) {
	const url = `https://github.com/${repo}/pull/${number}`;

	return {
		title: [{ name: `Title of #${number}`, url, text: title }],
		description: [{ name: `Description of #${number}`, url, text: body }],
		commits: commits.map((commit) => ({
			name: `Commit message "${commit.title}"`,
			url: `${url}/commits`,
			text: `${commit.title}\n${commit.body}`,
		})),
		issue: issues
			.filter(({ problem }) => !problem)
			.map((issue) => {
				const [owner, id] = issue.name.split('#');

				return {
					name: `Issue ${owner === repo ? `#${id}` : issue.name}`,
					url: `https://github.com/${owner}/issues/${id}`,
					text: `${issue.title}\n${issue.body}`,
				};
			}),
	};
}

/** Finds the words of a person in what they wrote. */
function locateWords({ says, from }, { pull }) {
	const [found] = writingsOf(pull)[from].flatMap((writing) => {
		const place = findWords(writing.text ?? '', says);

		return place ? [{ ...writing, place }] : [];
	});

	if (!found) {
		return `quotes words that the ${from === 'commits' ? 'commit messages do' : `${from} does`} not hold; copy them exactly`;
	}

	const { place } = found;

	return {
		source: {
			kind: 'author',
			name: found.name,
			url: found.url,
			quote: plain(found.text.slice(place.start, place.end)),
			about: `${from === 'issue' ? 'The issue' : 'The author'} says this. The scripts did not check it.`,
		},
		evidence: {
			name: `${found.name}, which a person wrote. ${BETWEEN_MARKS}`,
			text: markWords(found.text, place),
		},
		holds: found.text,
	};
}

/** Searches both commits for words that no file has. */
async function locateNothing({ absent, except = [] }, { commits }) {
	const [head, base] = await Promise.all(['head', 'base'].map((side) => commits.search(side, absent)));
	const others = head.places.filter(({ path }) => !except.includes(path));
	const idle = except.filter((file) => !head.places.some(({ path }) => path === file));

	if (others.length > 0) {
		return `says that no other file holds "${absent}", and ${others
			.slice(0, 5)
			.map(({ path, line }) => `${path} does in line ${line}`)
			.join(', ')}`;
	}

	if (idle.length > 0) {
		return `leaves out ${idle.join(', ')}, which ${idle.length === 1 ? 'does' : 'do'} not hold "${absent}" in the head commit`;
	}

	if (!head.isComplete || !base.isComplete) {
		return `cannot be proved, because not every file of the project was searched for "${absent}"; say it without that claim`;
	}

	const where =
		except.length > 0 ? `no file other than ${except.map((file) => `\`${file}\``).join(', ')}` : 'no file';
	const larger = ({ large }, there = '') =>
		large > 0 ? ` ${plural(large, 'larger file')} ${large === 1 ? 'was' : 'were'} not read${there}.` : '';
	const about = `After the change, ${where} holds it. The scripts searched ${plural(head.searched, 'file')}.${larger(head)} Before the change, ${base.places.length === 0 ? 'no file' : plural(base.places.length, 'file')} held it.${larger(base, ' there')} ${NOT_SEARCHED}`;

	return {
		source: { kind: 'nothing', name: `Search for ${absent}`, about },
		evidence: {
			name: `Search for ${absent}`,
			text: [about, ...base.places.map(({ path, line }) => `before the change: ${path}, line ${line}`)].join(
				'\n',
			),
		},
		holds: `${absent}\n${except.join('\n')}`,
	};
}

/** Finds out whether the project already names an address, because a page never sends a reader to an invented one. */
async function locateLink({ link, name }, { commits }) {
	const evidence = { name: `The address of ${name}`, text: `${link}\nAn address proves nothing by itself.` };

	if (await commits.hasAddress('base', link)) {
		return { source: { kind: 'site', name, url: link }, evidence, holds: '' };
	}

	if (await commits.hasAddress('head', link)) {
		const about = `This pull request adds the address, so it is not a link here: \`${link}\``;

		return { source: { kind: 'site', name, about }, evidence, holds: '' };
	}

	return `names ${link}, which neither the project nor a package it installs has; run \`prepare\` first if a package names it, or leave it out`;
}

/** Finds quoted words on a page of documentation. */
async function locateDocs({ docs: address, quote }, { commits, docs }) {
	const [secret] = privateValueProblems(address);

	if (secret) {
		return `${secret} in its address, so the page was not opened`;
	}

	const isKnown = async (url) => {
		const named = ownerOf(url) ? [] : addressesAbove(url).map((above) => commits.hasAddress('base', above));

		return Boolean(ownerOf(url)) || (await Promise.all(named)).includes(true);
	};

	if (!(await isKnown(address))) {
		return `names ${address}, which is no official documentation that the scripts know, and no address above it is in the project or in a package it installs; quote the standard, or the manual of the one who makes the thing`;
	}

	const page = await docs.read(address, isKnown);

	if (typeof page === 'string') {
		return `names ${address}, which ${page}`;
	}

	const { url, title, text, date } = page;
	const place = findWords(text, quote);

	if (!place) {
		return `quotes words that ${address} does not hold; open the page and copy them exactly`;
	}

	const owner = ownerOf(url);
	const site = owner ? `Documentation of ${owner}` : 'A site that the project or a package it installs names';

	return {
		source: {
			kind: 'docs',
			name: title,
			url,
			quote: plain(text.slice(place.start, place.end)),
			about: `${site}. The scripts read these words there on ${date}.`,
		},
		evidence: {
			name: `${title}, ${url}. ${BETWEEN_MARKS}`,
			text: markWords(text, place),
		},
		holds: text,
	};
}

/** What finds each kind of source. */
const LOCATE = { docs: locateDocs, quote: locateCode, says: locateWords, absent: locateNothing, link: locateLink };

/**
 * Finds a source.
 *
 * @param {Record<string, any>} source The source as the data describes it, without a mistake in its fields.
 * @param {Places} places The pull request and its commits.
 * @returns {Promise<Located | string>} The source, or what is wrong with it.
 */
export async function locate(source, places) {
	return LOCATE[kindOfSource(source)](source, places);
}
