// Finds what proves each text that a page states as a fact, and pairs the two for an audit.
import { escapePattern, privateValueProblems, redactFile } from '../../core/text/guard.mjs';
import { RUN, outsideCode, partsOf } from '../../core/text/markers.mjs';
import { keysOnPath } from '../../records/keys.mjs';
import { runsCode } from '../applicability.mjs';
import { describeMissing } from '../code-names.mjs';
import { linesAt } from '../excerpts.mjs';
import { isInside } from '../forms/checker.mjs';
import { findClaim, numbersIn } from '../forms/claims.mjs';
import { proveDiagrams } from './diagrams.mjs';
import { proveEdits, proveHeadings } from './labels.mjs';
import { cut, locate, numberedLines } from './locate.mjs';
import { unknownNames } from './names.mjs';

/** The most lines of a patch and of a part of the data that an auditor is shown. */
const MAX_PATCH_LINES = 80;
const MAX_FORM_LINES = 60;

/** The number of an issue or a pull request of the same repository. */
const ISSUE = /(?<![\w/&#])#(\d+)\b/g;

/** The path of a term, or of a part of it. */
const TERM = /^terms\[\d+\]/;

/**
 * What a page states, with what proves it.
 *
 * @typedef {object} Entry
 * @property {string} path The path of the text in the data.
 * @property {string} text What it states, without marks.
 * @property {string} [about] The title that it stands under.
 * @property {{ name: string, text: string, whole?: string }[]} evidence What to compare it with, and all of it where the text
 *     leaves some out.
 * @property {string[]} [files] The files that the evidence is from.
 * @property {string[]} [cites] The sources that it names, other than what was recorded.
 * @property {string} [recorded] The artifact whose recorded run proves it as well.
 * @property {boolean} [isCompound] Whether it states several things, as a term and a diagram do.
 */

/**
 * What every text of the data rests on.
 *
 * @typedef {object} Proofs
 * @property {Record<string, any>} data The data, in which every issue that a text names carries a mark.
 * @property {Record<string, import('../../../render/page/sources.mjs').Source>} sources What the marks stand for on a page.
 * @property {Entry[]} entries What the pages state.
 * @property {string[]} paths The path of every text in the data that a page states as a fact.
 */

/**
 * What the search for proofs knows.
 *
 * @typedef {object} Places
 * @property {Record<string, any>} pull The run.
 * @property {import('../github.mjs').ChangedFile[]} files The changed files.
 * @property {import('../../project/commits.mjs').Commits} commits The two commits.
 * @property {ReturnType<typeof import('../../project/docs.mjs').openDocs>} docs Reads a page of documentation.
 */

/** Returns a part of the data as text in which a line break inside a value ends a word, as it does in the value. */
const searchable = (form) => JSON.stringify(form, null, 1).replace(/\\[nrt]/g, ' ');

/** Returns whether what stands beside a text can be read. A place that cannot has a problem of its own by now. */
const isReadable = ({ patch, file, lines }) =>
	isInside(patch) || (isInside(file) && lines?.length === 2 && lines.every(Number.isInteger));

/** Returns what stands beside a text on the page, as evidence and as a place for its names. */
async function readBeside(beside, { files, commits }) {
	if (beside.known !== undefined || (beside.form === undefined && !isReadable(beside))) {
		return { evidence: { name: 'Beside it', text: beside.known ?? '' }, held: '', whole: '', isFree: true };
	}

	if (beside.form !== undefined) {
		const whole = JSON.stringify(beside.form, null, 1);
		const text = cut(whole, MAX_FORM_LINES);

		return {
			evidence: {
				name: beside.name ?? 'What runs',
				text,
				// A change to what is not shown has to ask again as well.
				...(text === whole ? {} : { whole }),
			},
			held: searchable(beside.form),
			whole: '',
			isAnywhere: true,
		};
	}

	if (beside.patch !== undefined) {
		const { patch = '' } = files.find(({ path }) => path === beside.patch) ?? {};
		const contents = await Promise.all(['head', 'base'].map((side) => commits.getFile(side, beside.patch)));
		const whole = contents.filter((content) => content !== null).join('\n');

		return {
			evidence: patch
				? { name: `The changes of ${beside.patch}`, text: cut(redactFile(patch), MAX_PATCH_LINES) }
				: { name: beside.patch, text: numberedLines(contents.find(Boolean) ?? '', [1, 40], 0) },
			held: `${patch}\n${whole}`,
			whole,
			file: beside.patch,
		};
	}

	const { file, side, lines } = beside;
	const content = (await commits.getFile(side, file)) ?? '';
	const [first, last] = lines;

	return {
		evidence: {
			name: `${file}, lines ${first} to ${last}, ${side === 'base' ? 'before' : 'after'} the change`,
			text: cut(numberedLines(content, lines, 0), MAX_PATCH_LINES),
		},
		held: linesAt(content, lines).join('\n'),
		whole: content,
		file,
	};
}

/** Returns the numbers of this repository's issues and pull requests that the author names, and of the pull request itself. */
function namedIssues({ repo, number, title, body, commits, issues }) {
	const texts = [title, body, ...commits.flatMap((commit) => [commit.title, commit.body])];
	const linked = issues
		.map(({ name }) => name.split('#'))
		.filter(([owner]) => owner.toLowerCase() === repo.toLowerCase());
	const own = escapePattern(repo);
	const pattern = new RegExp(
		String.raw`(?:(?<![\w/&-])#|(?<![\w/-])${own}#|github\.com/${own}/(?:issues|pull)/)(\d+)\b`,
		'gi',
	);
	const inTexts = texts.flatMap((text) => [...(text ?? '').matchAll(pattern)]);

	return new Set([String(number), ...linked.map(([, id]) => id), ...inTexts.map(([, id]) => id)]);
}

/** Changes the text at a path of the data, such as `architecture.walk[0].before`. */
function changeAt(data, path, change) {
	const keys = keysOnPath(path);
	const last = keys.pop();
	const parent = keys.reduce((value, key) => value[key], data);

	parent[last] = change(parent[last]);
}

/** Puts a mark after each issue that a text names, which leads to it, and refuses one that nobody else names. */
function linkIssues(check, data, { pull }) {
	const known = namedIssues(pull);
	const linked = structuredClone(data);
	const sources = {};

	for (const { path, text } of check.statements) {
		outsideCode(text, (part) => {
			for (const [, id] of part.matchAll(ISSUE)) {
				if (known.has(id)) {
					sources[`gh-${id}`] = {
						kind: 'site',
						name: `#${id}`,
						url: `https://github.com/${pull.repo}/issues/${id}`,
					};
				} else {
					check.add(path, `names #${id}, which neither the pull request nor its commits and issues name`);
				}
			}

			return part;
		});
		changeAt(linked, path, (value) => outsideCode(value, (part) => part.replace(ISSUE, '#$1[^gh-$1]')));
	}

	return { data: linked, sources };
}

/** Joins the parts of each term, which an auditor compares with each other. */
function joinTerms(entries) {
	const groups = Map.groupBy(entries, ({ path }) => TERM.exec(path)?.[0] ?? path);

	return [...groups].flatMap(([path, parts]) =>
		TERM.test(path)
			? [
					{
						path,
						text: [
							parts[0].about,
							...parts.map(({ path: at, text }) => `${at.slice(path.length + 1)}: ${text}`),
						].join('\n'),
						evidence: parts.flatMap(({ evidence }) => evidence),
						files: parts.flatMap(({ files = [] }) => files),
						cites: [...new Set(parts.flatMap(({ cites = [] }) => cites))],
						isCompound: true,
					},
				]
			: parts,
	);
}

/**
 * Finds the proof of every text that the checks collected, and adds a problem for each that has none.
 *
 * @param {import('../forms/checker.mjs').Checker} check What the checks of the forms collected.
 * @param {Record<string, any>} data The data.
 * @param {Places} places The pull request.
 * @returns {Promise<Proofs>} The proofs.
 */
export async function prove(check, data, places) {
	const { files, commits } = places;
	const described = data.sources ?? {};
	const located = new Map();
	const patches = files.map(({ patch = '' }) => patch).join('\n');

	/** Finds a source once, and reports what is wrong with it once. */
	const find = (id) => {
		if (!located.has(id)) {
			const at = `sources.${id}`;
			const isBroken = check.problems.some(
				(problem) => problem.startsWith(`${at}.`) || problem.startsWith(`${at}:`),
			);

			located.set(
				id,
				isBroken
					? Promise.resolve(null)
					: locate(described[id], places).then((found) => {
							if (typeof found === 'string') {
								check.add(at, found);

								return null;
							}

							return found;
						}),
			);
		}

		return located.get(id);
	};

	/** Pairs one part of a text with what proves it. */
	const provePart = async ({ path, about, beside }, { text, ids }) => {
		const artifact = path.split('.')[0];
		const isRun = ids.includes(RUN);
		const others = ids.filter((id) => id !== RUN);
		const unknown = others.filter((id) => !Object.hasOwn(described, id));

		if (unknown.length > 0) {
			check.add(path, `names ${unknown.map((id) => `[^${id}]`).join(', ')}, which \`sources\` does not have`);

			return [];
		}

		if (isRun && !runsCode(artifact, data[artifact])) {
			check.add(path, `names [^${RUN}], but ${artifact} runs nothing; quote the code in place of it`);

			return [];
		}

		const [found, near] = await Promise.all([
			Promise.all(others.map(find)),
			Promise.all(beside.map((each) => readBeside(each, places))),
		]);

		if (found.includes(null)) {
			return [];
		}

		if (!isRun && near.length === 0 && found.every(({ source }) => source.kind === 'site')) {
			check.add(path, 'is proved by nothing but an address; name the code or the words that say it as well');

			return [];
		}

		await checkNames({ path, text }, { found, near, isRun, form: data[artifact], beside, ids });

		return [
			{
				path,
				text,
				about,
				evidence: [...found, ...near].map(({ evidence }) => evidence),
				cites: others,
				files: [...others.flatMap((id) => described[id].file ?? []), ...near.flatMap(({ file }) => file ?? [])],
				...(isRun ? { recorded: artifact } : {}),
			},
		];
	};

	/** Checks that what proves a text holds the code and the amounts it names. */
	const checkNames = async ({ path, text }, { found, near, isRun, form, beside, ids }) => {
		if (near.some(({ isFree }) => isFree) && ids.length === 0) {
			return;
		}

		const [place] = beside;
		const own = isRun ? [patches, searchable(form)] : [];
		const shown = [...near.map(({ held }) => held), ...found.map(({ source }) => source.quote ?? ''), ...own];
		const amount = findClaim(text, numbersIn(shown.join('\n')));

		// A comparison is refused before its sources are looked for.
		if (amount && !amount.isCompared) {
			check.add(
				path,
				`says "${amount.words}", which its sources do not hold; quote the line that sets it, or say it in words`,
			);
		}

		if (ids.length === 0 && beside.length === 1 && place.lines) {
			const problem = describeMissing(text, { ...place, content: near[0].whole });

			if (problem) {
				check.add(path, problem);

				return;
			}
		}

		const unknown = await unknownNames(
			text,
			{
				text: [...near.map(({ held }) => held), ...found.map(({ holds }) => holds), ...own].join('\n'),
				whole: [...near.map(({ whole }) => whole), ...found.map(({ holds }) => holds)].join('\n'),
				isAnywhere: isRun || near.some(({ isAnywhere }) => isAnywhere),
			},
			places,
		);

		if (unknown.length > 0) {
			check.add(
				path,
				`names ${unknown.join(', ')}, which its sources do not hold; quote the code that does, or say it in words`,
			);
		}
	};

	const entries = await Promise.all(
		check.statements.map(async (statement) =>
			(await Promise.all(partsOf(statement.text).map((part) => provePart(statement, part)))).flat(),
		),
	);

	await Promise.all(
		check.labels.map(async ({ path, text }) => {
			const unknown = await unknownNames(text, { text: patches, isAnywhere: true }, places);

			if (unknown.length > 0) {
				check.add(path, `names ${unknown.join(', ')}, which neither commit has`);
			}
		}),
	);

	const linked = linkIssues(check, data, places);
	const used = await Promise.all([...located].map(async ([id, found]) => [id, (await found)?.source]));
	const sources = {
		...Object.fromEntries(used.filter(([, source]) => source)),
		...linked.sources,
		[RUN]: { kind: 'run', name: 'What the scripts recorded for this page' },
	};

	for (const problem of new Set(Object.values(sources).flatMap(({ quote = '' }) => privateValueProblems(quote)))) {
		check.add('sources', `${problem}; quote another line`);
	}

	const paths = check.statements.map(({ path }) => path);

	if (check.problems.length > 0) {
		return { data: linked.data, sources, paths, entries: [] };
	}

	const stated = [
		...joinTerms([...entries.flat(), ...(await proveDiagrams(data, commits))]),
		...(await proveEdits(data, commits)),
	];

	return { data: linked.data, sources, paths, entries: [...stated, ...proveHeadings(check.labels, stated)] };
}
